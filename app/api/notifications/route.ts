import type { NextRequest } from "next/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { db } from "../../server/db";
import { digest, rateLimit, guestId } from "../../server/auth";
import {
  guestRows,
  bookingRows,
  updateVerifiedEmail,
} from "../../server/booking";
import { guestNotices, markRead, resend } from "../../server/notifications";
import { emailSettings, submitEmail } from "../../server/email";
import { deliveryStatus } from "../../server/email-provider";
import config from "../../server/communication.json";
import { renderTemplate } from "../../platform";
const codes = db.collection<{
  _id: string;
  hash: string;
  expiresAt: Date;
  remaining: number;
}>("codes");
const reply = (value: object, status = 200) => Response.json(value, { status });
export async function POST(req: NextRequest) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return reply({}, 415);
  const owner = await guestId(req);
  try {
    const body = await req.json();
    if (!owner)
      return body?.action === "list"
        ? reply({ items: [], refs: [] })
        : reply({ error: "SESSION" }, 401);
    const lang = body.lang === 1 ? 1 : 0;
    if (body.action === "list") {
      const rows = await guestRows(owner);
      const refs = rows.map((r) => r.ref);
      return reply({ items: await guestNotices(owner, rows, lang), refs });
    }
    if (body.action === "read") {
      await markRead(owner, z.string().max(180).parse(body.id));
      return reply({ ok: true });
    }
    const ref = z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^TTB-[A-Z0-9-]{6,40}$/)
      .parse(body.ref);
    if (body.action === "resend") {
      const [r] = await guestRows(owner, ref);
      if (!r || !(await rateLimit("resend:" + ref, 3, 600)))
        return reply({ error: "LIMIT" }, 429);
      if (!(await resend(r, z.uuid().parse(body.key))))
        return reply({ error: "UNAVAILABLE" }, 503);
      return reply({ ok: true });
    }
    const email = z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .pipe(z.email())
      .parse(body.email);
    const mode = z.enum(["recover", "change"]).parse(body.mode);
    const _id = digest([owner, ref, email, mode].join("/"));
    if (body.action === "request") {
      if (
        !(await rateLimit("code:" + owner, 5, 600)) ||
        !(await rateLimit("mail:" + email, 5, 600))
      )
        return reply({ error: "LIMIT" }, 429);
      const profile = await emailSettings();
      const delivery = deliveryStatus(profile.value);
      if (delivery === "BLOCKED" || delivery === "OFF")
        return reply({ error: "UNAVAILABLE" }, 503);
      const [r] =
        mode === "recover"
          ? await bookingRows({ ref, email })
          : await guestRows(owner, ref);
      if (r) {
        const code = String(randomInt(100000, 1000000));
        const expiresAt = new Date(Date.now() + 600000);
        await codes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        const hash = digest(_id + code);
        await codes.replaceOne(
          { _id },
          { hash, remaining: 5, expiresAt },
          { upsert: true },
        );
        const template =
          config.verificationEmail.templates[lang ? "th-TH" : "en-GB"];
        const text = renderTemplate(template.body, { code, minutes: 10 });
        if (delivery === "SIMULATE") {
          const mail = db.collection("verificationMailbox");
          await mail.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
          await mail.insertOne({
            to: email,
            ref,
            subject: template.subject,
            body: text,
            createdAt: new Date(),
            expiresAt,
          });
        } else {
          // Never store real codes in plaintext or expose account existence.
          const result = await submitEmail(profile, {
            id: "verify/" + crypto.randomUUID(),
            to: email,
            subject: template.subject,
            text,
          });
          if (!["ACCEPTED", "TIMEOUT"].includes(result.status))
            await codes.deleteOne({ _id, hash });
        }
      }
      return reply({ ok: true });
    }
    if (body.action === "verify") {
      const code = z
        .string()
        .regex(/^\d{6}$/)
        .parse(body.code);
      const challenge = await codes.findOneAndUpdate(
        { _id, remaining: { $gt: 0 }, expiresAt: { $gt: new Date() } },
        { $inc: { remaining: -1 } },
      );
      if (
        !challenge ||
        challenge.hash !== digest(_id + code) ||
        !(await codes.deleteOne({ _id, hash: challenge.hash })).deletedCount
      )
        return reply({ error: "CODE" }, 403);
      if (mode === "change") await updateVerifiedEmail(owner, ref, email);
      else {
        if (!(await bookingRows({ ref, email })).length)
          return reply({ error: "CODE" }, 403);
        const grants = db.collection("guestGrants");
        await grants.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        await grants.updateOne(
          { owner, ref },
          { $set: { expiresAt: new Date(Date.now() + 86400000) } },
          { upsert: true },
        );
      }
      return reply({ ok: true });
    }
    return reply({ error: "INVALID" }, 400);
  } catch (e) {
    return reply(
      { error: e instanceof z.ZodError ? "INVALID" : "UNAVAILABLE" },
      400,
    );
  }
}
