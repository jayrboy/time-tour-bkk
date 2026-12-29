import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { BSON, ObjectId } from "mongodb";
import { NextRequest } from "next/server.js";

test(
  "Log maintenance requires an admin and a matching backup",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    assert.equal(uri.protocol, "mongodb:");
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname));
    const name = "test_logs_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    uri.search = "?directConnection=true";
    process.env.MONGODB_URI = uri.href;
    process.env.VERCEL_ENV = "development";
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    const { db, client } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });

    const { POST } = await import("../app/api/admin/route.ts");
    const { seedAdmin } = await import("../app/server/admin-credentials.ts");
    const password = randomUUID();
    await seedAdmin(db, password);
    process.env.TTB_STAFF_PASSWORD = randomUUID();
    const post = (cookie, action, values) =>
      POST(
        new NextRequest("http://localhost/api/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({ action, ...values }),
        }),
      );
    const login = async (id, password) => {
      const response = await post("", "login", { id, password });
      assert.equal(response.status, 200);
      return response.headers.get("set-cookie").split(";")[0];
    };
    const admin = await login("admin", password);
    const otherSession = await login("admin", password);
    const staff = await login("staff", process.env.TTB_STAFF_PASSWORD);
    const run = async (action, values) => {
      const res = await post(admin, action, values);
      assert.equal(res.status, 200, action);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return res.json();
    };
    const reject = async (action, values, cookie = admin) =>
      assert.equal((await post(cookie, action, values)).ok, false, action);
    const backup = async (filter) => {
      const file = await run("logBackup", filter);
      assert.equal(file.bytes, Buffer.byteLength(file.content));
      assert.ok(file.bytes <= 1024 * 1024);
      assert.ok(file.filename);
      const { records } = BSON.EJSON.parse(file.content);
      assert.equal(records.length, file.count);
      return {
        records,
        clear: {
          ...filter,
          token: file.token,
          confirm: "CLEAR",
          checksum: createHash("sha256").update(file.content).digest("hex"),
        },
      };
    };
    const filter = { kind: "audit", before: "2024-02-01" };
    const old = new Date("2024-01-31T16:59:59.999Z");
    const boundary = new Date("2024-01-31T17:00:00Z");
    const logs = db.collection("auditLogs");
    const row = (patch = {}) => ({
      _id: new ObjectId(),
      actor: "tester",
      action: "login",
      createdAt: old,
      environment: "UAT",
      ...patch,
    });

    for (const action of ["logPreview", "logBackup", "logClear"]) {
      assert.equal((await post("", action, filter)).status, 401);
      assert.equal((await post(staff, action, filter)).status, 403);
    }
    for (const patch of [
      { kind: "reservations" },
      { before: "2024-02-30" },
      { before: "9999-12-31" },
    ])
      await reject("logPreview", { ...filter, ...patch });

    const original = row({ target: "ทดสอบ" });
    const protectedRows = [
      row({ createdAt: boundary }),
      row({ environment: "Production" }),
    ];
    await logs.insertMany([original, ...protectedRows]);
    const preview = await run("logPreview", filter);
    assert.equal(preview.total, 1);
    assert.equal(preview.count, 1);
    assert.ok(preview.bytes > 0);
    assert.equal(preview.token, undefined);
    assert.equal(preview.content, undefined);
    const { records, clear } = await backup(filter);
    assert.deepEqual(records, [original]);
    await reject("logClear", clear, otherSession);
    const afterExpiry = Date.now() + 11 * 60 * 1000;
    const clock = t.mock.method(Date, "now", () => afterExpiry);
    try {
      const expired = await post(admin, "logClear", clear);
      assert.equal(expired.status, 409);
    } finally {
      clock.mock.restore();
    }
    for (const patch of [
      { checksum: "0".repeat(64) },
      { confirm: "" },
      { token: undefined },
      { token: clear.token + "x" },
      { before: "2024-02-02" },
    ])
      await reject("logClear", { ...clear, ...patch });
    assert.deepEqual(await logs.findOne({ _id: original._id }), original);
    await logs.updateOne(
      { _id: original._id },
      { $set: { target: "changed" } },
    );
    await reject("logClear", clear);
    const fresh = await backup(filter);
    assert.deepEqual(fresh.records, [{ ...original, target: "changed" }]);
    assert.deepEqual(await run("logClear", fresh.clear), {
      deleted: 1,
      remaining: 0,
    });
    await reject("logClear", fresh.clear);
    assert.equal(await logs.findOne({ _id: original._id }), null);
    for (const doc of protectedRows)
      assert.deepEqual(await logs.findOne({ _id: doc._id }), doc);
    for (const action of ["logBackup", "logClear"]) {
      const entry = await logs.findOne({
        actor: "admin",
        action,
        source: "server",
        outcome: "completed",
        count: 1,
      });
      assert.ok(entry);
      assert.ok(!JSON.stringify(entry).includes(fresh.clear.token));
    }

    await t.test("A 500-row batch cannot clear the next page", async () => {
      const batch = Array.from({ length: 501 }, () => row());
      await logs.insertMany(batch);
      const preview = await run("logPreview", filter);
      assert.equal(preview.total, 501);
      assert.equal(preview.count, 500);
      const { records, clear } = await backup(filter);
      assert.equal(records.length, 500);
      assert.deepEqual(await run("logClear", clear), {
        deleted: 500,
        remaining: 1,
      });
      await reject("logClear", clear);
      const saved = new Set(records.map((r) => String(r._id)));
      assert.deepEqual(
        await logs.find({ createdAt: old, environment: "UAT" }).toArray(),
        batch.filter((r) => !saved.has(String(r._id))),
      );
    });

    await t.test(
      "Email cleanup preserves delivery keys, queues and bounce suppression",
      async () => {
        const jobs = db.collection("deliveries");
        const email = { ...filter, kind: "email" };
        const job = (status, patch = {}) => ({
          _id: randomUUID(),
          ref: "TTB-TEST",
          channel: "EMAIL",
          at: old,
          status,
          body: "ทดสอบ",
          html: "<p>Test</p>",
          recipientId: "recipient",
          ...patch,
        });
        const closed = job("ACCEPTED");
        const keep = [
          ...["BOUNCE", "RETRY", "SENDING", "QUEUED"].map((status) =>
            job(status),
          ),
          job("IN_APP", { channel: "IN_APP" }),
          job("ACCEPTED", { at: boundary }),
          job("ACCEPTED", { environment: "Production" }),
        ];
        await jobs.insertMany([closed, ...keep]);
        const { records, clear } = await backup(email);
        assert.deepEqual(records, [closed]);
        assert.deepEqual(await run("logClear", clear), {
          deleted: 1,
          remaining: 0,
        });
        assert.deepEqual(await jobs.findOne({ _id: closed._id }), {
          _id: closed._id,
          ref: closed.ref,
          archived: true,
        });
        for (const doc of keep)
          assert.deepEqual(await jobs.findOne({ _id: doc._id }), doc);
        assert.equal((await run("logPreview", email)).total, 0);

        // The file limit counts UTF-8 bytes, even for multi-byte Thai text.
        const body = "ก".repeat(4000);
        const large = Array.from({ length: 100 }, () =>
          job("ACCEPTED", { body }),
        );
        await jobs.insertMany(large);
        const limited = await backup(email);
        assert.ok(
          limited.records.length > 0 && limited.records.length < large.length,
        );
        assert.ok(limited.records.every((r) => r.body === body));
      },
    );
  },
);
