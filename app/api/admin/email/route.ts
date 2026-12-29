import type { NextRequest } from "next/server";
import { z } from "zod";
import { staff } from "../../../server/auth";
import { emailInfo, saveEmail } from "../../../server/email";
import { settings } from "../../../server/settings";
import config from "../../../server/communication.json";
import { renderTemplate, templateSample } from "../../../platform";

const json = (value: object, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

export async function POST(request: NextRequest) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    return json({ error: "INVALID" }, 415);
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return json({ error: "FORBIDDEN" }, 403);
  try {
    const user = await staff(request);
    if (!user) return json({ error: "LOGIN" }, 401);
    if (user.role !== "admin") return json({ error: "FORBIDDEN" }, 403);
    const body = await request.json();
    if (body?.action === "get") {
      const [info, current] = await Promise.all([emailInfo(), settings()]);
      const locale = body.lang === 1 ? "th-TH" : "en-GB";
      const event = "BOOKING_CONFIRMED";
      const index = config.templates.findIndex(
        (t) =>
          t.event === event && t.channel === "EMAIL" && t.locale === locale,
      );
      const template = current.templates[index];
      const vars = templateSample(event, config.templatePreviewData[locale]);
      return json({
        ...info,
        preview: {
          enabled: template.enabled,
          subject: renderTemplate(template.heading, vars),
          text: renderTemplate(template.body, vars),
        },
      });
    }
    await saveEmail(body, user.id);
    return json({ ok: true });
  } catch (e) {
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return json({ error: "INVALID" }, 400);
    const error = e instanceof Error ? e.message : "";
    if (error === "STALE") return json({ error }, 409);
    if (error === "UNCHANGED") return json({ error }, 400);
    if (error === "FORBIDDEN") return json({ error }, 403);
    return json({ error: "UNAVAILABLE" }, 503);
  }
}
