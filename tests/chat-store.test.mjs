import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { ChatStore } from "../app/server/chatStore.ts";

const uri = process.env.CHAT_TEST_URI;
test(
  "chat operations are atomic, uniquely queued, idempotent, and session scoped",
  { skip: !uri },
  async (t) => {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
    const db = client.db("test_chat_" + randomUUID().replaceAll("-", ""));
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const store = new ChatStore(db);
    const owner = randomUUID();
    const [a, b] = await Promise.all([
      store.open(owner, 0),
      store.open(owner, 1),
    ]);
    assert.equal(a._id, b._id);
    assert.equal(await store.current(randomUUID()), null);
    const queued = await store.change(a, "handoff", { status: "WAITING" });
    assert.equal(queued.version, 1);
    assert.equal(await store.change(a, "bot", { status: "BOT" }), null);
    const claims = await Promise.all(
      ["one", "two"].map((id) =>
        store.change(queued, "claim-" + id, { status: "HUMAN", assignee: id }),
      ),
    );
    assert.equal(claims.filter(Boolean).length, 1);
    const winner = claims.find(Boolean);
    const id = randomUUID();
    const msg = {
      id,
      by: "staff",
      time: new Date().toISOString(),
      text: "Hello",
      visible: true,
    };
    const sent = await store.change(winner, id, {
      messages: [msg],
      unread: true,
    });
    assert.equal((await store.current(owner)).messages.length, 1);
    assert.equal(await store.change(sent, id, { messages: [msg, msg] }), null);
    assert.equal(await store.change(winner, "stale", { unread: false }), null);
    await store.change(sent, "close", { status: "CLOSED" });
    const next = await store.open(owner, 1, sent._id);
    assert.notEqual(next._id, sent._id);
    assert.equal(next.messages.length, 0);
    assert.equal((await store.current(owner))._id, next._id);
  },
);
