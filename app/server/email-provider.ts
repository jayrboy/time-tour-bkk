import { z } from "zod";
import config from "./communication.json";

const defaults = config.channels.EMAIL;
const address = z.string().trim().max(254).toLowerCase().pipe(z.email());
export const emailSchema = z.strictObject({
  deliveryMode: z.enum(["OFF", "SIMULATE", "LIVE"]),
  fromName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^<>",:;\r\n]+$/),
  fromAddress: address,
  replyTo: address,
  maxRetries: z.int().min(0).max(defaults.retryDelaySeconds.length),
  quotaAlertPercent: z.int().min(1).max(100),
});
export type EmailConfig = z.infer<typeof emailSchema>;
export const initialEmail: EmailConfig = {
  deliveryMode: "SIMULATE",
  fromName: defaults.fromName,
  fromAddress: defaults.fromAddress,
  replyTo: defaults.replyTo,
  maxRetries: defaults.maxRetries,
  quotaAlertPercent: defaults.quotaAlertPercent,
};

type Env = Record<string, string | undefined>;
export function readiness(env: Env = process.env) {
  const sender = address.safeParse(env.TTB_EMAIL_FROM).data;
  const approved = sender && !sender.endsWith(".invalid") ? sender : null;
  const production = env.VERCEL_ENV === "production";
  const hasKey = !!env.RESEND_API_KEY?.trim();
  return {
    production,
    hasKey,
    approved,
    ready: !!approved && production && hasKey,
  };
}

export function deliveryStatus(
  config: EmailConfig,
  env: Env = process.env,
): EmailConfig["deliveryMode"] | "BLOCKED" {
  if (config.deliveryMode !== "LIVE") return config.deliveryMode;
  const { approved, ready } = readiness(env);
  return ready &&
    approved === config.fromAddress &&
    config.replyTo.split("@")[1] === approved.split("@")[1]
    ? "LIVE"
    : "BLOCKED";
}

export type Mail = {
  id: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
};
type Outcome = {
  status: "ACCEPTED" | "TIMEOUT" | "FAILED" | "TEMPORARY" | "QUOTA" | "BLOCKED";
  retryAfter?: number;
  daily?: number;
  monthly?: number;
};
function quota(headers: Headers, period: string) {
  const value = headers.get("x-resend-" + period + "-quota");
  return value && /^\d{1,9}$/.test(value) ? Number(value) : undefined;
}

// Only the fixed endpoint and verified sender profile can be used. Provider
// responses can contain addresses or credentials, so only return known fields.
export async function sendResend(
  config: EmailConfig,
  mail: Mail,
  env: Env = process.env,
  request: typeof fetch = fetch,
): Promise<Outcome> {
  if (deliveryStatus(config, env) !== "LIVE") return { status: "BLOCKED" };
  if (!address.safeParse(mail.to).success || /[\r\n]/.test(mail.subject))
    return { status: "FAILED" };
  try {
    const response = await request("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY?.trim(),
        "Content-Type": "application/json",
        "Idempotency-Key": "timetourbkk/" + mail.id,
      },
      body: JSON.stringify({
        from: config.fromName + " <" + config.fromAddress + ">",
        reply_to: config.replyTo,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }),
    });
    const usage = {
      daily: quota(response.headers, "daily"),
      monthly: quota(response.headers, "monthly"),
    };
    const result = await response.json().catch(() => null);
    if (response.ok)
      return {
        ...usage,
        status: typeof result?.id === "string" ? "ACCEPTED" : "TIMEOUT",
      };
    if (
      response.status === 429 &&
      ["daily_quota_exceeded", "monthly_quota_exceeded"].includes(result?.name)
    )
      return { ...usage, status: "QUOTA" };
    if (response.status === 429 || response.status >= 500) {
      const delay = Number(response.headers.get("retry-after"));
      return {
        ...usage,
        status: "TEMPORARY",
        retryAfter: Number.isSafeInteger(delay) && delay > 0 ? delay : 0,
      };
    }
    return { ...usage, status: "FAILED" };
  } catch {
    // A timeout may follow acceptance. Do not enqueue another attempt.
    return { status: "TIMEOUT" };
  }
}
