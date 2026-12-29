import { z } from "zod";
import { db } from "./db";
import { environment } from "./hosting";
import config from "./communication.json";
import {
  deliveryStatus,
  emailSchema,
  initialEmail,
  readiness,
  sendResend,
  type EmailConfig,
  type Mail,
} from "./email-provider";

export type EmailRevision = {
  _id: string;
  version: number;
  environment: string;
  value: EmailConfig;
  actor: string;
  reason: string;
  createdAt: Date;
  liveSince: Date | null;
};

// An immutable revision ID provides compare-and-swap even on standalone MongoDB.
const revisions = db.collection<EmailRevision>("emailSettings");
const usage = db.collection<{ _id: string; used: number }>("emailUsage");
const revisionId = (version: number) =>
  environment + ":" + String(version).padStart(16, "0");

export async function emailSettings(): Promise<EmailRevision> {
  const current = await revisions.findOne(
    { _id: { $gte: revisionId(0), $lte: revisionId(Number.MAX_SAFE_INTEGER) } },
    { sort: { _id: -1 } },
  );
  return (
    current ?? {
      _id: revisionId(0),
      version: 0,
      environment,
      value: initialEmail,
      actor: "system",
      reason: "",
      createdAt: new Date(0),
      liveSince: null,
    }
  );
}
export async function emailStatus() {
  return deliveryStatus((await emailSettings()).value);
}

const command = z.strictObject({
  action: z.literal("save"),
  version: z.int().nonnegative(),
  environment: z.literal(environment),
  value: emailSchema,
  reason: z.string().trim().min(2).max(300),
  confirmLive: z.boolean(),
});

export async function saveEmail(input: unknown, actor: string) {
  const { value, reason, version, confirmLive } = command.parse(input);
  const current = await emailSettings();
  if (current.version !== version) throw Error("STALE");
  if (
    value.deliveryMode === "LIVE" &&
    (!confirmLive || deliveryStatus(value) !== "LIVE")
  )
    throw Error("FORBIDDEN");
  if (JSON.stringify(current.value) === JSON.stringify(value))
    throw Error("UNCHANGED");
  const createdAt = new Date();
  const _id = revisionId(version + 1);
  try {
    await revisions.insertOne({
      _id,
      environment,
      version: version + 1,
      value,
      actor,
      reason,
      createdAt,
      liveSince:
        value.deliveryMode === "LIVE" ? (current.liveSince ?? createdAt) : null,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw Error("STALE");
    throw error;
  }
  await db.collection("auditLogs").insertOne({
    actor,
    environment,
    createdAt,
    action: "email",
    target: value.deliveryMode + " · v" + (version + 1),
  });
}

function periods() {
  const day = new Date().toISOString().slice(0, 10);
  return [day, day.slice(0, 7)].map((key) => environment + ":" + key);
}

export async function emailInfo() {
  const current = await emailSettings();
  const { value, actor, version, createdAt } = current;
  const [day, month] = periods();
  const status = deliveryStatus(value);
  const rows =
    status === "LIVE"
      ? await usage.find({ _id: { $in: [day, month] } }).toArray()
      : [];
  const profile = config.channels.EMAIL.providerProfiles["resend-free"];
  return {
    version,
    value,
    actor,
    createdAt: createdAt.toISOString(),
    status,
    setup: readiness(),
    quotas: [day, month].map((key, i) => ({
      used: rows.find((row) => row._id === key)?.used ?? null,
      limit: i ? profile.monthlyQuota : profile.dailyQuota,
    })),
  };
}

export async function submitEmail(profile: EmailRevision, mail: Mail) {
  const current = await emailSettings();
  if (current.version !== profile.version || !current.liveSince)
    return { status: "BLOCKED" } as const;
  const result = await sendResend(current.value, mail);
  const keys = periods();
  for (const [i, used] of [result.daily, result.monthly].entries()) {
    if (used !== undefined)
      await usage.updateOne(
        { _id: keys[i] },
        { $max: { used } },
        { upsert: true },
      );
  }
  return result;
}
