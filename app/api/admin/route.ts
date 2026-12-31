import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { chatAssistant } from "../../server/chatAssistant";
import {
  login,
  logout,
  staff,
  users,
  changeAccount,
  rateLimit,
} from "../../server/auth";
import { db } from "../../server/db";
import { emailStatus } from "../../server/email";
import { storageStatus } from "../../server/storage";
import {
  backupLogs,
  clearLogs,
  previewLogs,
} from "../../server/log-maintenance";
import { customers, customerHistory } from "../../server/customers";
import {
  auditAction,
  auditFailure,
  auditFile,
  auditPage,
} from "../../server/audit";
import { environment, secureRequest } from "../../server/hosting";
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
import config from "../../server/communication.json";

const json = (value: object, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
const denied = () => json({ error: "FORBIDDEN" }, 403);
const audit = db.collection("auditLogs");
export async function POST(req: NextRequest) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({}, 415);
  if (req.headers.get("sec-fetch-site") === "cross-site") return denied();
  let tracked:
    { actor: string; action: string; requestId?: string } | undefined;
  try {
    const body = await req.json();
    if (
      !body ||
      typeof body.action !== "string" ||
      (body.environment !== undefined && body.environment !== environment)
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
      const actor = await staff(req);
      await logout(req);
      if (actor) await auditAction(actor.id, "logout");
      const res = json({ ok: true });
      res.cookies.delete("ttbStaff");
      return res;
    }
    const user = await staff(req);
    if (!user) return json({ error: "LOGIN" }, 401);
    const admin = user.role === "admin";
    const canEdit = allowed(user.role);
    if (action === "session") return json({ user, environment, canEdit });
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
          { environment, source: { $exists: false } },
          { projection: { actor: 1, action: 1, target: 1, createdAt: 1 } },
        )
        .sort({ createdAt: -1 })
        .limit(80)
        .toArray();
      return json({ rows: await history(), logs });
    }
    if (["draft", "publish", "rollback"].includes(action) && canEdit.length) {
      tracked = { actor: user.id, action };
      const revision = await saveRevision(user, action, body);
      await auditAction(user.id, action, {
        target: "v" + revision.version + " · " + revision.changes.join(", "),
      });
      return json({ ok: true });
    }
    if (action === "ping" && user.role === "developer") {
      const start = performance.now();
      await db.command({ ping: 1 });
      return json({
        latency: Math.round(performance.now() - start),
        environment,
        email: await emailStatus(),
        ai: chatAssistant().status,
      });
    }
    if (!admin) return denied();
    if (
      [
        "createAccount",
        "updateAccount",
        "deleteAccount",
        "role",
        "sign",
        "announce",
        "withdraw",
        "logBackup",
        "logClear",
      ].includes(action)
    )
      tracked = { actor: user.id, action };
    let target: string;
    switch (action) {
      case "logPreview":
      case "logBackup":
      case "logClear": {
        if (!(await rateLimit("log-maintenance:" + user.id, 60, 60)))
          throw Error("LIMIT");
        if (action === "logPreview") return json(await previewLogs(body));
        const cookie = req.cookies.get("ttbStaff")?.value;
        if (!cookie) return denied();
        return json(
          action === "logBackup"
            ? await backupLogs(user.id, cookie, body)
            : await clearLogs(user.id, cookie, body),
        );
      }
      case "audit":
        return json(await auditPage(body));
      case "auditFile":
        if (!(await rateLimit("file-events:" + user.id, 120, 60)))
          throw Error("LIMIT");
        await auditFile(user.id, body);
        return json({ ok: true });
      case "customers": {
        const requestId =
          body.export === true ? z.uuid().parse(body.requestId) : undefined;
        tracked = {
          actor: user.id,
          action: requestId ? "customers.export" : "customers",
          requestId,
        };
        const result = await customers(body);
        if (requestId || result.page === 1)
          await auditAction(
            user.id,
            tracked.action,
            requestId
              ? {
                  requestId,
                  count: result.items.length,
                  target: "p" + result.page,
                }
              : { count: result.summary.customers },
          );
        return json(result);
      }
      case "customerHistory": {
        tracked = { actor: user.id, action };
        const result = await customerHistory(body);
        if (result.page === 1)
          await auditAction(user.id, action, { count: result.total });
        return json(result);
      }
      case "storage":
        return json(await storageStatus());
      case "accounts":
        return json({ items: await users() });
      case "role":
      case "createAccount":
      case "updateAccount":
      case "deleteAccount":
        target = await changeAccount(user, body);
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
    await auditAction(user.id, action, { target });
    return json({ ok: true });
  } catch (e) {
    if (tracked)
      await auditFailure(tracked.actor, tracked.action, e, tracked.requestId);
    const error = e instanceof Error ? e.message : "";
    if (error === "FORBIDDEN") return denied();
    if (error === "STALE" || error === "ACCOUNT_EXISTS")
      return json({ error }, 409);
    if (error === "LIMIT") return json({ error }, 429);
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
