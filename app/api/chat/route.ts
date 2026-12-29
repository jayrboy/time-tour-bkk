import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "../../server/db";
import { environment } from "../../server/hosting";
import { staff, rateLimit, guestId } from "../../server/auth";
import { settings } from "../../server/settings";
import { guestRows, preview } from "../../server/booking";
import { selectionSchema } from "../../server/booking-rules";
import { defaultPickups, pickupIdFor } from "../../master-data";
import { tourSlots, tourTimes, type CatalogTour } from "../../tour-catalog";
import { ChatStore, type ChatRecord } from "../../server/chatStore";
import { answer, travelDate } from "../../server/chatAssistant";
import { canAct, queueState, staffHistory } from "../../server/chatPolicy";
import config from "../../server/communication.json";
import type { Choice, Message, Room, Team } from "../../chat/types";

const store = new ChatStore(db);
const presence = db.collection<{ _id: string; team: Team; seen: Date }>(
  "chatPresence",
);
const respond = (data: object, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const failure = (status: number) => respond({ error: status }, status);
const instant = () => new Date();
const language = z.union([z.literal(0), z.literal(1)]);
const choice = z
  .strictObject({
    ...selectionSchema.pick({
      date: true,
      count: true,
      children: true,
      trip: true,
      extra: true,
      slot: true,
      pickupId: true,
      days: true,
      planId: true,
    }).shape,
  })
  .refine((o) => o.children < o.count);
const base = { room: z.uuid(), key: z.uuid() };
const message = z.string().trim().min(1).max(1000);
const request = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("start"),
    previous: z.uuid().optional(),
    lang: language,
  }),
  z.strictObject({ op: z.literal("read"), room: z.uuid(), version: z.int() }),
  z.strictObject({
    op: z.literal("send"),
    ...base,
    text: message,
    lang: language,
    choice,
    bookingKey: z.uuid().optional(),
    mode: z.enum(["BOT", "SUPPORT"]),
  }),
  z.strictObject({
    op: z.literal("handoff"),
    ...base,
    share: z.boolean(),
    choice,
    lang: language,
  }),
  z.strictObject({ op: z.literal("resume"), ...base }),
  z.strictObject({ op: z.literal("claim"), ...base, version: z.int() }),
  z.strictObject({
    op: z.literal("reply"),
    ...base,
    text: message,
    version: z.int(),
  }),
  z.strictObject({ op: z.literal("close"), ...base, version: z.int() }),
  z.strictObject({
    op: z.literal("transfer"),
    ...base,
    version: z.int(),
    team: z.enum(["tour-support", "supervisor"]),
    reason: z.string().trim().min(1).max(240),
  }),
]);

function view(room: ChatRecord, agent?: string, include = true): Room {
  return {
    id: room._id,
    version: room.version,
    lang: room.lang,
    status: room.status,
    team: room.team,
    assignee: room.assignee,
    mine: !!agent && room.assignee === agent,
    context: room.context,
    updatedAt: room.updatedAt.toISOString(),
    queuedAt: room.queuedAt?.toISOString(),
    unread: room.unread,
    escalated: agent ? room.escalated : undefined,
    transferReason: agent ? room.transferReason : undefined,
    messages: !include
      ? []
      : agent
        ? staffHistory(room.messages)
        : room.messages,
  };
}

async function queue(team: Team) {
  const online = await presence.findOne({
    seen: { $gte: new Date(Date.now() - 25_000) },
    ...(team === "supervisor" ? { team } : {}),
  });
  return queueState(instant(), !!online, config.chat.serviceHours.closedDates);
}

function queued(status: "WAITING" | "OFFLINE", team: Team) {
  return {
    status,
    team,
    assignee: undefined,
    queuedAt: instant(),
    escalated: false,
    queueSince: status === "WAITING" ? instant() : undefined,
  };
}

async function syncQueue(team: Team) {
  const status = await queue(team);
  const other = status === "WAITING" ? "OFFLINE" : "WAITING";
  await store.rooms.updateMany(
    { current: true, team, status: other },
    {
      $set: {
        status,
        queueSince: status === "WAITING" ? instant() : undefined,
      },
      $inc: { version: 1 },
    },
  );
  if (status === "WAITING") {
    const cutoff = new Date(
      Date.now() - config.chat.escalateAfterMinutes * 60_000,
    );
    await store.rooms.updateMany(
      {
        current: true,
        status,
        team,
        escalated: false,
        queueSince: { $lte: cutoff },
      },
      { $set: { escalated: true }, $inc: { version: 1 } },
    );
  }
}

async function inbox(req: NextRequest) {
  const actor = await staff(req);
  if (!actor || !["admin", "staff"].includes(actor.role)) return failure(403);
  const admin = actor.role === "admin";
  await presence.updateOne(
    { _id: actor.id },
    {
      $set: { team: admin ? "supervisor" : "tour-support", seen: instant() },
    },
    { upsert: true },
  );
  await syncQueue("tour-support");
  if (admin) await syncQueue("supervisor");
  const scope = {
    current: true,
    ...(admin ? {} : { team: "tour-support" as const }),
    $or: [
      { status: "WAITING" as const },
      { status: "OFFLINE" as const },
      { status: "HUMAN" as const, ...(admin ? {} : { assignee: actor.id }) },
    ],
  };
  const rooms = await store.rooms
    .find(scope, { projection: { messages: 0, operations: 0 } })
    .sort({ escalated: -1, queuedAt: 1 })
    .limit(100)
    .toArray();
  const selected = req.nextUrl.searchParams.get("room");
  const detail =
    selected && rooms.some((r) => r._id === selected)
      ? await store.rooms.findOne({ _id: selected, ...scope })
      : null;
  return respond({
    chat: true,
    admin,
    rooms: rooms.map((r) =>
      detail && detail._id === r._id
        ? view(detail, actor.id)
        : view(r, actor.id, false),
    ),
  });
}

export async function GET(req: NextRequest) {
  try {
    const { ai, chat } = await settings();
    if (!chat)
      return respond({ chat: false, ai: false, room: null, rooms: [] });
    if (req.nextUrl.searchParams.has("staff"))
      return inbox(req).catch(() => failure(503));
    const guest = await guestId(req);
    if (!guest && req.nextUrl.searchParams.has("peek"))
      return respond({ unread: false });
    if (!guest) return failure(401);
    if (req.nextUrl.searchParams.has("peek")) {
      const unread = await store.rooms.findOne(
        { guest, current: true, unread: true },
        { projection: { _id: 1 } },
      );
      return respond({ unread: !!unread, chat });
    }
    let room = await store.current(guest);
    if (room && (room.status === "WAITING" || room.status === "OFFLINE")) {
      const state = await queue(room.team);
      if (state !== room.status) {
        await store.rooms.updateOne(
          { _id: room._id, version: room.version, status: room.status },
          {
            $set: {
              status: state,
              queueSince: state === "WAITING" ? instant() : undefined,
            },
            $inc: { version: 1 },
          },
        );
        room = await store.current(guest);
      }
    }
    const after = req.nextUrl.searchParams.get("after");
    if (after && room) {
      const seen = room.messages.findIndex((m) => m.id === after);
      if (seen >= 0)
        return respond({
          ai,
          chat,
          after,
          room: view({ ...room, messages: room.messages.slice(seen + 1) }),
        });
    }
    return respond({ ai, chat, room: room ? view(room) : null });
  } catch {
    return failure(503);
  }
}

function context(tour: CatalogTour, c: Choice, lang: number, point: string) {
  const days = c.days ?? tour.minDays;
  return [
    tour.name[lang],
    tour.plans?.find((plan) => plan.id === c.planId)?.name[lang],
    travelDate(c.date, lang),
    tourTimes(c.slot, tour).departureTime,
    days + (lang ? " วัน" : days === 1 ? " day" : " days"),
    c.count + (lang ? " คน" : c.count === 1 ? " guest" : " guests"),
    point,
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function POST(req: NextRequest) {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return failure(415);
  if (req.headers.get("sec-fetch-site") === "cross-site") return failure(403);
  if (Number(req.headers.get("content-length")) > 12_000) return failure(413);
  const parsed = request.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400);
  const action = parsed.data;
  try {
    const { ai, chat, tours, pickups = defaultPickups } = await settings();
    if (!chat) return failure(403);
    if (
      action.op === "claim" ||
      action.op === "transfer" ||
      action.op === "reply" ||
      action.op === "close"
    ) {
      const actor = await staff(req);
      if (!actor || !["admin", "staff"].includes(actor.role))
        return failure(403);
      const room = await store.rooms.findOne({
        _id: action.room,
        current: true,
      });
      if (!room || (room.team !== "tour-support" && actor.role !== "admin"))
        return failure(403);
      const key = actor.id + ":" + action.key;
      if (room.operations.includes(key)) return respond({ ok: true });
      if (!canAct(actor, room, action.op))
        return failure(action.op === "claim" ? 409 : 403);
      if (room.version !== action.version) return failure(409);
      let patch: Partial<ChatRecord>;
      if (action.op === "claim")
        patch = { status: "HUMAN", assignee: actor.id, escalated: false };
      else if (action.op === "close") patch = { status: "CLOSED" };
      else if (action.op === "transfer") {
        patch = {
          ...queued(await queue(action.team), action.team),
          transferReason: action.reason,
        };
      } else {
        const msg: Message = {
          id: action.key,
          by: "staff",
          name: actor.id,
          time: instant().toISOString(),
          text: action.text,
          visible: true,
        };
        patch = { messages: [...room.messages, msg], unread: true };
      }
      if (!(await store.change(room, key, patch))) return failure(409);
      if (action.op !== "reply")
        await db.collection("auditLogs").insertOne({
          actor: actor.id,
          action: "chat." + action.op,
          target: room._id,
          createdAt: instant(),
          environment,
          team: patch.team ?? room.team,
          ...(action.op === "transfer" ? { reason: action.reason } : {}),
        });
      return respond({ ok: true });
    }

    const guest = await guestId(req);
    if (!guest) return failure(401);
    if (!(await rateLimit("chat:" + guest, 60, 60))) return failure(429);
    if (action.op === "start") {
      const room = await store.open(guest, action.lang, action.previous);
      return respond({ ai, chat, room: view(room) });
    }
    const room = await store.current(guest);
    if (!room || room._id !== action.room) return failure(403);
    if (action.op === "read") {
      await store.rooms.updateOne(
        { guest, _id: action.room, version: action.version },
        { $set: { unread: false } },
      );
      return respond({ ok: true });
    }
    const key = "guest:" + action.key;
    if (room.operations.includes(key))
      return respond({ ai, chat, room: view(room) });
    if (room.status === "CLOSED") return failure(409);
    let patch: Partial<ChatRecord>;
    if (action.op === "resume") {
      if (room.status === "BOT" || (!ai && room.status === "HUMAN"))
        return failure(409);
      patch = {
        status: "BOT",
        assignee: undefined,
        team: "tour-support",
        botSince: room.messages.length,
        queuedAt: undefined,
        transferReason: undefined,
        escalated: false,
        context: undefined,
      };
    } else if (action.op === "handoff") {
      if (room.status !== "BOT") return respond({ ai, chat, room: view(room) });
      const tour = tours[action.choice.trip];
      const point = pickups.find(
        (p) => p.active && p.id === pickupIdFor(action.choice),
      );
      if (
        !tour?.active ||
        tour.archived ||
        !point ||
        (tour.kind === "airport" && point.id !== "hotel") ||
        !tourSlots(tour).includes(action.choice.slot)
      )
        return failure(400);
      patch = {
        ...queued(await queue("tour-support"), "tour-support"),
        lang: action.lang,
        context: context(
          tour,
          action.choice,
          action.lang,
          point.name[action.lang],
        ),
        messages: room.messages.map((msg, i) =>
          action.share && i >= room.botSince ? { ...msg, visible: true } : msg,
        ),
      };
    } else {
      const bot = room.status === "BOT";
      if ((action.mode === "BOT") !== bot || (bot && !ai)) return failure(409);
      const msg: Message = {
        id: action.key,
        by: "guest",
        time: instant().toISOString(),
        text: action.text,
        visible: !bot,
      };
      const messages = [...room.messages, msg];
      patch = { messages, lang: action.lang };
      if (bot) {
        const reply = await answer(action.text, action.lang, action.choice, {
          tours,
          pickups,
          now: instant(),
          quote: preview,
          status: async () => {
            if (!action.bookingKey) return null;
            const found = (await guestRows(guest)).find(
              (r) => r.key === action.bookingKey && r.owner === guest,
            );
            return found?.status ?? null;
          },
        });
        const latest = await settings();
        if (!latest.chat || !latest.ai) return failure(409);
        messages.push({
          id: crypto.randomUUID(),
          by: "AI",
          time: instant().toISOString(),
          text: reply.text,
          visible: false,
          reply,
        });
        patch.lang = reply.lang;
      }
    }
    const changed = await store.change(room, key, patch);
    if (changed) return respond({ ai, chat, room: view(changed) });
    const latest = await store.current(guest);
    if (latest?._id === room._id && latest.operations.includes(key))
      return respond({ ai, chat, room: view(latest) });
    return failure(409);
  } catch {
    return failure(503);
  }
}
