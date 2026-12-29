import { db } from "./db";
import { digest } from "./auth";
import config from "./communication.json";
import { settings } from "./settings";
import {
  emailSettings,
  emailInfo,
  emailStatus,
  submitEmail,
  type EmailRevision,
} from "./email";
import { deliveryStatus } from "./email-provider";
import { bookingRows, type BookingRecord } from "./booking";
import {
  renderTemplate,
  shouldRemind,
  reminderTime,
  type Account,
} from "../platform";
import { z } from "zod";
import { roles } from "../platform";

type Settings = Awaited<ReturnType<typeof settings>>;
export type Notice = {
  ref?: string;
  id: string;
  heading: string;
  body: string;
  at: Date;
  target: string;
  pinned?: boolean;
  read?: boolean;
};
type Delivery = {
  _id: string;
  ref: string;
  event: string;
  revision: number;
  channel: string;
  at: Date;
  heading: string;
  body: string;
  status: string;
  version: number;
  locale: string;
  attempts: number;
  nextAttempt?: Date;
  claimedAt?: Date;
  emailVersion?: number;
  live?: boolean;
  masked: string;
  html?: string;
  recipientId?: string;
};
const jobs = db.collection<Delivery>("deliveries");
const reads = db.collection<{ _id: string; at: Date }>("reads");
const news = db.collection<{
  _id: string;
  headline: string[];
  body: string[];
  roles: string[];
  startsAt: Date;
  expiresAt: Date | null;
  pinned: boolean;
  enabled: boolean;
  actor: string;
}>("news");
export const listNews = () =>
  news.find({}).sort({ startsAt: -1 }).limit(100).toArray();
export async function publishNews(input: unknown, user: Account) {
  const localized = z.array(z.string().trim().min(1).max(2000)).length(2);
  const value = z
    .strictObject({
      headline: localized,
      body: localized,
      roles: z.array(z.enum(roles)).min(1),
      startsAt: z.iso.datetime(),
      expiresAt: z.union([z.iso.datetime(), z.literal("")]),
      pinned: z.boolean(),
    })
    .parse(input);
  if (value.expiresAt && value.expiresAt <= value.startsAt)
    throw Error("INVALID");
  const _id = crypto.randomUUID();
  await news.insertOne({
    ...value,
    _id,
    startsAt: new Date(value.startsAt),
    expiresAt: value.expiresAt ? new Date(value.expiresAt) : null,
    actor: user.id,
    enabled: true,
  });
  return _id;
}
export const withdrawNews = (id: string) =>
  news.updateOne({ _id: id }, { $set: { enabled: false } });
export const markRead = (user: string, id: string) =>
  reads.updateOne(
    { _id: user + ":" + id },
    { $set: { at: new Date() } },
    { upsert: true },
  );
async function withReads(user: string, list: Notice[]) {
  const ids = await reads.distinct("_id", {
    _id: { $in: list.map((n) => user + ":" + n.id) },
  });
  const seen = new Set(ids);
  return list
    .map((n) => ({ ...n, read: seen.has(user + ":" + n.id) }))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || +b.at - +a.at)
    .slice(0, 100);
}
function message(
  s: Settings,
  event: string,
  audience: string,
  channel: string,
  locale: string,
  values: Record<string, string | number>,
) {
  const i = config.templates.findIndex(
    (t) =>
      t.event === event &&
      t.audience === audience &&
      t.channel === channel &&
      t.locale === locale,
  );
  const template = s.templates[i];
  if (!template?.enabled) return null;
  return {
    heading: renderTemplate(template.heading, values),
    body: renderTemplate(template.body, values),
  };
}
const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function fields(r: BookingRecord, s: Settings, locale: string) {
  const th = locale === "th-TH";
  return {
    tourName: (r.tourName ?? s.tours[r.trip].name)[+th],
    bookingRef: r.ref,
    tripDate: r.meetingAt.toLocaleDateString(locale, {
      timeZone: "Asia/Bangkok",
      dateStyle: "medium",
    }),
    meetingTime: r.meetTime,
    departureTime: r.departureTime,
    meetingPoint: r.pickup[+th],
    passengerCount: r.count,
  };
}
function mailContent(heading: string, body: string, th: boolean) {
  const host =
    process.env.VERCEL_PROJECT_PRODUCTION_URL || "time-tour-bkk.vercel.app";
  const actions = Object.values(config.emailActions)
    .map(
      (a) =>
        '<a href="https://' +
        escapeHtml(host) +
        (th ? "/th" : "/en") +
        a.route +
        '">' +
        a[th ? "th-TH" : "en-GB"] +
        "</a>",
    )
    .join(" · ");
  return (
    '<main style="max-width:540px;font:16px/1.5 system-ui"><h2>' +
    escapeHtml(heading) +
    "</h2><p>" +
    escapeHtml(body).replaceAll("\n", "<br>") +
    "</p>" +
    actions +
    "</main>"
  );
}
const failures = ["BOUNCE", "QUOTA", "TIMEOUT", "FAILED", "BLOCKED"];
function sendResult(
  mode: Settings["simulation"] | "ACCEPTED" | "FAILED" | "BLOCKED",
  at: Date,
  attempts: number,
  maxRetries: number,
  retryAfter = 0,
) {
  if (mode === "TEMPORARY" && attempts <= maxRetries)
    return {
      status: "RETRY",
      attempts,
      nextAttempt: new Date(
        +at +
          Math.max(
            retryAfter,
            config.channels.EMAIL.retryDelaySeconds[attempts - 1],
          ) *
            1000,
      ),
    };
  return {
    status:
      mode === "OK" ? "SIMULATED" : mode === "TEMPORARY" ? "FAILED" : mode,
    attempts,
  };
}
async function deliver(
  r: BookingRecord,
  s: Settings,
  event: string,
  at: Date,
  channel: string,
  profile?: EmailRevision,
  manual = "",
) {
  const _id = [r.ref, r.scheduleVersion, event, channel, manual].join(":");
  const locale = r.notificationLocale || r.locale;
  const content = message(
    s,
    event,
    "BOOKER",
    channel,
    locale,
    fields(r, s, locale),
  );
  if (!content) return false;
  const email = channel === "EMAIL";
  const recipientId = email ? digest(r.email) : "";
  const mode = email && profile ? deliveryStatus(profile.value) : "IN_APP";
  const live = mode === "LIVE";
  let outcome: Pick<Delivery, "attempts" | "status" | "nextAttempt"> = {
    status: mode,
    attempts: 0,
  };
  if (mode === "IN_APP") outcome.attempts = 1;
  else if (mode === "SIMULATE" && profile) {
    const blocked = await jobs.findOne({
      recipientId,
      status: "BOUNCE",
      live: { $ne: true },
    });
    outcome = sendResult(
      blocked ? "BOUNCE" : s.simulation,
      at,
      1,
      profile.value.maxRetries,
    );
  } else if (live) {
    // Turning on live delivery must never replay old simulated/offline events.
    outcome.status =
      profile?.liveSince && at >= profile.liveSince ? "QUEUED" : "SKIPPED";
  }
  const item: Delivery = {
    _id,
    ref: r.ref,
    event,
    revision: r.scheduleVersion,
    channel,
    at,
    ...content,
    ...outcome,
    version: s.version,
    locale,
    masked: email ? r.email.slice(0, 1) + "***@***" : "",
    recipientId,
    ...(email && profile ? { emailVersion: profile.version, live } : {}),
  };
  if (email)
    item.html = mailContent(content.heading, content.body, locale === "th-TH");
  await jobs.updateOne({ _id }, { $setOnInsert: item }, { upsert: true });
  if (manual && profile && outcome.status === "QUEUED")
    await attemptLive(item, profile);
  return true;
}

// Claim before any external request. Expired claims are marked unknown, not
// reissued. A provider timeout does not establish that sending failed.
async function attemptLive(job: Delivery, profile: EmailRevision) {
  const claim = await jobs.updateOne(
    {
      _id: job._id,
      status: job.status,
      live: true,
      attempts: job.attempts,
      emailVersion: job.emailVersion,
    },
    {
      $set: { status: "SENDING", claimedAt: new Date() },
      $inc: { attempts: 1 },
    },
  );
  if (!claim.modifiedCount) return;
  const [row] = await bookingRows({ ref: job.ref });
  const now = new Date();
  const stale =
    !row ||
    row.scheduleVersion !== job.revision ||
    job.emailVersion !== profile.version ||
    digest(row.email) !== job.recipientId ||
    (job.event === "TRIP_DAY" &&
      (row.status !== "CONFIRMED" ||
        now >= row.meetingAt ||
        !(await settings()).reminders)) ||
    (job.attempts > 0 && +now - +job.at >= 23 * 3600000);
  let result: Pick<Delivery, "status" | "nextAttempt"> = {
    status: "CANCELLED",
  };
  if (!stale) {
    const outcome = await submitEmail(profile, {
      id: job._id,
      to: row.email,
      subject: job.heading,
      text: job.body,
      html: job.html,
    });
    result = sendResult(
      outcome.status,
      now,
      job.attempts + 1,
      profile.value.maxRetries,
      "retryAfter" in outcome ? outcome.retryAfter : 0,
    );
  }
  await jobs.updateOne(
    { _id: job._id, status: "SENDING", attempts: job.attempts + 1 },
    { $set: result },
  );
}
export async function resend(r: BookingRecord, key: string) {
  const [s, profile] = await Promise.all([settings(), emailSettings()]);
  const mode = deliveryStatus(profile.value);
  if (mode === "OFF" || mode === "BLOCKED") return false;
  return deliver(
    r,
    s,
    r.status === "CANCELLED"
      ? "BOOKING_CANCELLED"
      : r.scheduleVersion > 1
        ? "BOOKING_CHANGED"
        : "BOOKING_CONFIRMED",
    new Date(),
    "EMAIL",
    profile,
    "resend-" + key,
  );
}
async function materialize(
  rows: BookingRecord[],
  s: Settings,
  now: Date,
  channels: string[],
  profile?: EmailRevision,
) {
  if (!rows.length) return;
  const existing = new Set(
    await jobs.distinct("_id", { ref: { $in: rows.map((row) => row.ref) } }),
  );
  for (const r of rows) {
    const last = r.events.find(
      (e) =>
        e.scheduleVersion === r.scheduleVersion &&
        e.event.startsWith("BOOKING_"),
    );
    if (!last) continue;
    const event = last.event;
    for (const channel of channels) {
      const missing = (type: string) =>
        !existing.has([r.ref, r.scheduleVersion, type, channel, ""].join(":"));
      if (missing(event)) await deliver(r, s, event, last.at, channel, profile);
      if (
        s.reminders &&
        missing("TRIP_DAY") &&
        shouldRemind(r, last.at, now, s.leadMinutes)
      ) {
        const [latest] = await bookingRows({ ref: r.ref, status: "CONFIRMED" });
        if (latest?.scheduleVersion === r.scheduleVersion)
          await deliver(latest, s, "TRIP_DAY", now, channel, profile);
      }
    }
  }
}
export async function processNotifications(now = new Date(), ref?: string) {
  const scope = ref === undefined ? {} : { ref };
  const [rows, s, profile] = await Promise.all([
    bookingRows(scope),
    settings(),
    emailSettings(),
  ]);
  const recent = new Map(rows.map((r) => [r.ref, r]));
  await materialize(rows, s, now, ["IN_APP", "EMAIL"], profile);
  await jobs.updateMany(
    {
      ...scope,
      status: "SENDING",
      claimedAt: { $lte: new Date(Date.now() - 120000) },
    },
    { $set: { status: "TIMEOUT" } },
  );
  for (const j of await jobs
    .find({
      ...scope,
      $or: [
        { status: "QUEUED", live: true },
        { status: "RETRY", nextAttempt: { $lte: now } },
      ],
    })
    .toArray()) {
    if (j.live) {
      await attemptLive(j, profile);
      continue;
    }
    const r = recent.get(j.ref);
    const stale =
      profile.value.deliveryMode !== "SIMULATE" ||
      !r ||
      r.scheduleVersion !== j.revision ||
      (j.event === "TRIP_DAY" &&
        (now >= r.meetingAt || r.status !== "CONFIRMED" || !s.reminders));
    const result = stale
      ? { status: "CANCELLED" }
      : sendResult(s.simulation, now, j.attempts + 1, profile.value.maxRetries);
    await jobs.updateOne(
      { _id: j._id, status: "RETRY", attempts: j.attempts },
      { $set: result },
    );
  }
}
export async function deliveryLog() {
  const [list, rows, s, status] = await Promise.all([
    jobs
      .find({ channel: "EMAIL" }, { projection: { recipientId: 0 } })
      .sort({ at: -1 })
      .limit(150)
      .toArray(),
    bookingRows(),
    settings(),
    emailStatus(),
  ]);
  const pending = rows
    .filter(
      (r) =>
        (status === "SIMULATE" || status === "LIVE") &&
        r.status === "CONFIRMED" &&
        r.meetingAt > new Date() &&
        s.reminders &&
        reminderTime(r.meetingAt, s.leadMinutes) > new Date(),
    )
    .map((r) => ({ ref: r.ref, at: reminderTime(r.meetingAt, s.leadMinutes) }));
  return { list, pending, emailStatus: status };
}
export async function guestNotices(
  owner: string,
  rows: BookingRecord[],
  lang: number,
) {
  const refs = rows.map((row) => row.ref);
  if (rows.length)
    await materialize(rows, await settings(), new Date(), ["IN_APP"]);
  const notices: Notice[] = [];
  const entries = await jobs
    .find({ channel: "IN_APP", ref: { $in: refs } })
    .sort({ at: -1 })
    .limit(100)
    .toArray();
  for (const j of entries)
    notices.push({
      id: j._id,
      ref: j.ref,
      heading: j.heading,
      body: j.body,
      at: j.at,
      target: "list",
    });
  const room = await db
    .collection("chatRooms")
    .findOne({ guest: owner, unread: true, current: true });
  if (room) {
    const s = await settings();
    const content = message(
      s,
      "STAFF_REPLIED",
      "ROOM_OWNER",
      "IN_APP",
      (room.lang ?? lang) ? "th-TH" : "en-GB",
      {},
    );
    if (s.chat && content)
      notices.push({
        id: "reply-" + room._id + "-" + room.version,
        ...content,
        at: room.updatedAt,
        target: "chat",
      });
  }
  return withReads(owner, notices);
}
export async function staffNotices(user: Account, lang: number) {
  const locale = lang ? "th-TH" : "en-GB";
  const now = new Date(),
    s = await settings(),
    items: Notice[] = [];
  for (const n of await news
    .find({
      enabled: true,
      roles: user.role,
      startsAt: { $lte: now },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
    .toArray()) {
    const content = message(s, "NEWS_PUBLISHED", "STAFF", "IN_APP", locale, {
      headline: n.headline[lang],
    });
    if (content)
      items.push({
        id: n._id,
        heading: content.heading + " · " + content.body,
        body: n.body[lang],
        at: n.startsAt,
        pinned: n.pinned,
        target: "",
      });
  }
  if (user.role === "admin") {
    const { quotas, value, status } = await emailInfo();
    if (status === "LIVE") {
      for (const [index, { used, limit }] of quotas.entries()) {
        if (used === null || used * 100 < limit * value.quotaAlertPercent)
          continue;
        const period = now.toISOString().slice(0, index ? 7 : 10);
        items.push({
          id: "email-quota-" + period,
          heading: lang ? "ใกล้ถึงโควตาอีเมล" : "Email quota alert",
          body: "Resend · " + period + " UTC · " + used + " / " + limit,
          at: now,
          target: "email",
        });
      }
    }
    for (const r of await bookingRows()) {
      for (const e of r.events) {
        const values = fields(r, s, locale);
        const content = message(s, e.event, "STAFF", "IN_APP", locale, values);
        const id =
          r.ref +
          "-" +
          e.event +
          "-" +
          e.scheduleVersion +
          "-" +
          e.at.getTime();
        if (content)
          items.push({ id, ...content, at: e.at, target: "operations" });
        else if (e.event === "CHANGE_REQUESTED" && r.changeRequested)
          items.push({
            id,
            heading: lang ? "คำขอเปลี่ยนแปลง" : "Change requested",
            body: r.ref,
            at: e.at,
            target: "operations",
          });
      }
    }
    for (const j of await jobs
      .find({ status: { $in: failures } })
      .sort({ at: -1 })
      .limit(50)
      .toArray()) {
      const content = message(s, "EMAIL_FAILED", "STAFF", "IN_APP", locale, {
        bookingRef: j.ref,
      });
      if (content)
        items.push({
          id: j._id,
          ...content,
          at: j.at,
          target: "notifications/deliveries",
        });
    }
  }
  if (s.chat && ["admin", "staff"].includes(user.role)) {
    const rooms = await db
      .collection("chatRooms")
      .find({
        current: true,
        $or: [
          {
            status: { $in: ["WAITING", "OFFLINE"] },
            team: {
              $in:
                user.role === "admin"
                  ? ["tour-support", "supervisor"]
                  : ["tour-support"],
            },
          },
          { status: "HUMAN", assignee: user.id },
        ],
      })
      .toArray();
    for (const room of rooms) {
      if (room.status === "HUMAN" && room.messages?.at(-1)?.by !== "guest")
        continue;
      const at = room.queuedAt ?? room.updatedAt;
      const content = message(
        s,
        room.status === "HUMAN" ? "CHAT_MESSAGE" : "CHAT_WAITING",
        "STAFF",
        "IN_APP",
        locale,
        {
          queueName: room.team,
          requestedTime: at.toLocaleTimeString(locale, {
            timeZone: "Asia/Bangkok",
          }),
        },
      );
      if (content)
        items.push({
          id: "room-" + room._id + "-" + room.version,
          ...content,
          at: room.updatedAt,
          target: "inbox",
        });
    }
  }
  return withReads(user.id, items);
}
