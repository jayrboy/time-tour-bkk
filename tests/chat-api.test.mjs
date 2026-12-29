import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Run with tsx and CHAT_TEST_URI pointing at a test MongoDB. Never use the application database.
test(
  "chat API protects handoff, replay, authorization, read-only pricing and feature flags",
  { skip: !process.env.CHAT_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.CHAT_TEST_URI);
    const testName = "test_chat_api_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + testName;
    process.env.MONGODB_URI = uri.href;
    const { NextRequest } = await import("next/server.js");
    const { db, client } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, testName);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { GET, POST } = await import("../app/api/chat/route.ts");
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    const { digest, guestToken, staffToken } =
      await import("../app/server/auth.ts");
    const { defaults } = await import("../app/server/settings.ts");
    const post = (cookie, body) =>
      POST(
        new NextRequest("http://localhost/api/chat", {
          method: "POST",
          headers: { cookie, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const get = (cookie, query = "") =>
      GET(
        new NextRequest("http://localhost/api/chat" + query, {
          headers: { cookie },
        }),
      );
    const guest = "tourGuest=" + (await guestToken(randomUUID()));
    const unrelated = "tourGuest=" + (await guestToken(randomUUID()));
    const choice = {
      trip: 0,
      date: "2034-01-15",
      count: 3,
      children: 1,
      extra: false,
      slot: "morning",
    };
    async function actor(id) {
      const token = randomUUID();
      await db.collection("staffSessions").insertOne({
        _id: digest(token),
        id,
        expiresAt: new Date(Date.now() + 60000),
      });
      return "ttbStaff=" + (await staffToken(token));
    }
    const staff = await actor("staff");
    const staff2 = await actor("staff2");
    const developer = await actor("developer");
    const { seedAdmin } = await import("../app/server/admin-credentials.ts");
    const { login } = await import("../app/server/auth.ts");
    const password = randomUUID();
    await seedAdmin(db, password);
    const admin = "ttbStaff=" + (await login("admin", password));
    assert.equal((await get(developer, "?staff=1")).status, 403);
    const opened = await (await post(guest, { op: "start", lang: 1 })).json();
    const room = opened.room.id;
    const question = {
      op: "send",
      mode: "BOT",
      room,
      text: "ผู้ใหญ่ 2 เด็ก 1 รับที่สยาม รถเหมาเท่าไร",
      lang: 1,
      choice,
      key: randomUUID(),
    };
    const first = await (await post(guest, question)).json();
    const ai = first.room.messages.at(-1).reply;
    assert.equal(ai.lang, 0);
    assert.equal(ai.choice.pickupId, "1");
    assert.equal(ai.card.total, 2700);
    assert.equal(ai.departures.length, 5);
    assert.equal(
      (
        await post(guest, {
          ...question,
          key: randomUUID(),
          choice: { ...choice, pickupAddress: "hidden hotel" },
        })
      ).status,
      400,
    );
    assert.equal(
      (await (await post(guest, question)).json()).room.messages.length,
      2,
    );
    assert.equal((await post(unrelated, question)).status, 403);
    assert.equal((await get(unrelated)).status, 200);
    assert.equal((await (await get(unrelated)).json()).room, null);
    assert.equal(await db.collection("reservations").countDocuments({}), 0);
    assert.equal(await db.collection("quotes").countDocuments({}), 0);

    const handoff = {
      op: "handoff",
      room,
      share: false,
      lang: 1,
      choice,
      key: randomUUID(),
    };
    const queued = await (await post(guest, handoff)).json();
    assert.equal(queued.room.status, "OFFLINE");
    assert.equal(
      (await post(guest, { ...question, key: randomUUID() })).status,
      409,
    );
    const support = {
      ...question,
      mode: "SUPPORT",
      text: "สวัสดี",
      key: randomUUID(),
    };
    assert.equal((await post(guest, support)).status, 200);
    const queue = await (await get(staff, "?staff=1&room=" + room)).json();
    assert.equal(queue.rooms.length, 1);
    assert.deepEqual(
      queue.rooms[0].messages.map((m) => m.text),
      ["สวัสดี"],
    );
    assert.equal(queue.rooms[0].guest, undefined);
    const claim = (cookie) =>
      post(cookie, {
        op: "claim",
        room,
        version: queue.rooms[0].version,
        key: randomUUID(),
      });
    const race = await Promise.all([claim(staff), claim(staff2)]);
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
    const winner = race[0].ok ? staff : staff2;
    const other = race[0].ok ? staff2 : staff;
    const latest = async () => (await (await get(guest)).json()).room;
    const reply = {
      op: "reply",
      room,
      text: "Good morning",
      key: randomUUID(),
      version: (await latest()).version,
    };
    assert.equal((await post(other, reply)).status, 403);
    const account = race[0].ok ? "staff" : "staff2";
    const access = db.collection("access");
    await access.insertOne({ _id: account, role: "viewer", enabled: true });
    assert.equal((await post(winner, reply)).status, 403);
    assert.equal((await get(winner, "?staff=1&room=" + room)).status, 403);
    await access.updateOne({ _id: account }, { $set: { role: "staff" } });
    assert.equal((await post(winner, reply)).status, 200);
    assert.equal((await post(winner, reply)).status, 200);
    assert.equal((await latest()).messages.length, 4);
    assert.equal((await latest()).unread, true);
    const delta = await (await get(guest, "?after=" + support.key)).json();
    assert.deepEqual(
      delta.room.messages.map((m) => m.text),
      ["Good morning"],
    );
    assert.equal(delta.after, support.key);
    const missed = await (await get(guest, "?after=" + randomUUID())).json();
    assert.equal(missed.after, undefined);
    assert.equal(missed.room.messages.length, 4);
    const transfer = {
      op: "transfer",
      room,
      key: randomUUID(),
      version: (await latest()).version,
      team: "supervisor",
      reason: "Escalation",
    };
    assert.equal((await post(winner, transfer)).status, 200);
    assert.equal(
      (await post(winner, { ...reply, key: randomUUID() })).status,
      403,
    );
    assert.equal(
      (await (await get(winner, "?staff=1&room=" + room)).json()).rooms.length,
      0,
    );
    const escalated = (await (await get(admin, "?staff=1&room=" + room)).json())
      .rooms[0];
    assert.equal(
      (
        await post(admin, {
          op: "claim",
          room,
          key: randomUUID(),
          version: escalated.version,
        })
      ).status,
      200,
    );
    assert.equal(
      (await post(guest, { op: "resume", room, key: randomUUID() })).status,
      200,
    );
    assert.equal((await latest()).status, "BOT");
    const newBotMessage = { ...question, key: randomUUID(), text: "ดูโปรแกรม" };
    assert.equal((await post(guest, newBotMessage)).status, 200);
    const sharedHistory = { ...handoff, share: true, key: randomUUID() };
    assert.equal((await post(guest, sharedHistory)).status, 200);
    const shared = (await (await get(staff, "?staff=1&room=" + room)).json())
      .rooms[0].messages;
    assert.ok(shared.some((m) => m.text === newBotMessage.text));
    assert.equal(
      shared.some((m) => m.text === question.text),
      false,
    );
    assert.equal(
      (await post(guest, { op: "resume", room, key: randomUUID() })).status,
      200,
    );
    await db.collection("configVersions").insertOne({
      _id: 2,
      values: {
        ...defaults,
        pickups: [
          ...defaults.pickups,
          {
            ...defaults.pickups[0],
            id: "pier",
            name: ["East Pier", "ท่าเรือตะวันออก"],
            bangkok: false,
            extra: true,
          },
        ],
      },
    });
    const changed = {
      ...choice,
      slot: "last",
      pickupId: "pier",
      days: 2,
      planId: "alternate",
    };
    const quote = await (
      await post(guest, {
        ...question,
        key: randomUUID(),
        choice: changed,
        text: "เช็กราคารถเหมา",
      })
    ).json();
    const card = quote.room.messages.at(-1).reply;
    assert.equal(card.choice.pickupId, "pier");
    assert.equal(card.choice.extra, true);
    assert.equal(card.card.total, 5670);
    assert.match(card.text, /East Pier/);
    assert.equal(
      (
        await post(guest, {
          ...handoff,
          key: randomUUID(),
          choice: { ...choice, pickupId: "unknown" },
        })
      ).status,
      400,
    );
    const moved = await (
      await post(guest, { ...handoff, key: randomUUID(), choice: card.choice })
    ).json();
    assert.match(moved.room.context, /ท่าเรือตะวันออก/);
    assert.match(moved.room.context, /09:30/);
    assert.match(moved.room.context, /2 วัน/);
    assert.equal(
      (await post(guest, { op: "resume", room, key: randomUUID() })).status,
      200,
    );
    await db
      .collection("configVersions")
      .insertOne({ _id: 3, values: { ...defaults, ai: false } });
    assert.equal(
      (await post(guest, { ...question, key: randomUUID() })).status,
      409,
    );
    assert.equal(
      (await post(guest, { ...handoff, key: randomUUID() })).status,
      200,
    );
    await db
      .collection("configVersions")
      .insertOne({ _id: 4, values: { ...defaults, chat: false } });
    assert.equal(
      (await post(guest, { ...support, key: randomUUID() })).status,
      403,
    );
    assert.equal((await (await get(guest)).json()).room, null);
  },
);
