import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { login, logout, staff, users, setRole } from "../../server/auth";
import { db } from "../../server/db";
import { secureRequest } from "../../server/hosting";
import {
  allowed,
  current,
  draftFor,
  history,
  saveRevision,
} from "../../server/settings";
import { allSigns, saveSign } from "../../server/signs";
import {
  deliveryLog,
  listNews,
  staffNotices,
  markRead,
  publishNews,
  withdrawNews,
} from "../../server/notifications";
import { roles } from "../../platform";
import config from "../../server/communication.json";

const json = (value: object, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
const denied = () => json({ error: "FORBIDDEN" }, 403);
const audit = db.collection("auditLogs");
export async function POST(req: NextRequest) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json({}, 415);
  try {
    const body = await req.json();
    if (
      !body ||
      typeof body.action !== "string" ||
      (body.environment !== undefined && body.environment !== "UAT")
    )
      return denied();
    const { action } = body;
    const lang = body.lang === 1 ? 1 : 0;
    if (action === "login") {
      const token = await login(
        z.string().max(50).parse(body.id),
        z.string().max(160).parse(body.password),
      );
      if (!token) return json({ error: "CREDENTIALS" }, 401);
      const res = json({ ok: true });
      res.cookies.set("ttbStaff", token, {
        sameSite: "strict",
        httpOnly: true,
        path: "/",
        secure: secureRequest(req.nextUrl.protocol),
        maxAge: 28800,
      });
      return res;
    }
    if (action === "logout") {
      await logout(req);
      const res = json({ ok: true });
      res.cookies.delete("ttbStaff");
      return res;
    }
    const user = await staff(req);
    if (!user) return json({ error: "LOGIN" }, 401);
    const admin = user.role === "admin";
    const canEdit = allowed(user.role);
    if (action === "session")
      return json({ user, environment: "UAT", canEdit });
    if (action === "notices")
      return json({ items: await staffNotices(user, lang) });
    if (action === "read") {
      await markRead(user.id, z.string().max(200).parse(body.id));
      return json({ ok: true });
    }
    if (action === "config" && canEdit.length) {
      const active = await current();
      const draft = await draftFor(user.id);
      return json({
        active,
        draft: draft?.version === active._id ? draft : null,
        templates: config.templates,
        preview: config.templatePreviewData,
      });
    }
    if (action === "history" && user.role !== "staff") {
      const logs = await audit
        .find(
          { environment: "UAT" },
          { projection: { actor: 1, action: 1, target: 1, createdAt: 1 } },
        )
        .sort({ createdAt: -1 })
        .limit(80)
        .toArray();
      return json({ rows: await history(), logs });
    }
    if (["draft", "publish", "rollback"].includes(action) && canEdit.length) {
      await saveRevision(user, action, body);
      return json({ ok: true });
    }
    if (action === "ping" && user.role === "developer") {
      const start = performance.now();
      await db.command({ ping: 1 });
      return json({
        latency: Math.round(performance.now() - start),
        environment: "UAT",
        email: "mock-email · SIMULATE",
        ai: "UAT",
      });
    }
    if (!admin) return denied();
    let target: string;
    switch (action) {
      case "accounts":
        return json({ items: await users() });
      case "role":
        target = z.string().parse(body.id);
        await setRole(
          target,
          z.enum(roles).parse(body.role),
          z.boolean().parse(body.enabled),
        );
        break;
      case "signs":
        return json({ items: await allSigns() });
      case "sign":
        target = await saveSign(body.value);
        break;
      case "news":
        return json({ items: await listNews() });
      case "announce":
        target = await publishNews(body.value, user);
        break;
      case "withdraw":
        target = z.uuid().parse(body.id);
        await withdrawNews(target);
        break;
      case "deliveries":
        return json(await deliveryLog());
      default:
        return denied();
    }
    await audit.insertOne({
      actor: user.id,
      action,
      target,
      environment: "UAT",
      createdAt: new Date(),
    });
    return json({ ok: true });
  } catch (e) {
    const error = e instanceof Error ? e.message : "";
    if (error === "FORBIDDEN") return denied();
    if (error === "STALE") return json({ error }, 409);
    if (
      ["UNCHANGED", "INVALID", "UNKNOWN_VARIABLE", "INVALID_TEMPLATE"].includes(
        error,
      )
    )
      return json({ error }, 400);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return json({ error: "INVALID" }, 400);
    return json({ error: "UNAVAILABLE" }, 503);
  }
}
