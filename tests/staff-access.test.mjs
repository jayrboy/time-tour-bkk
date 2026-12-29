import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server.js";

test(
  "Staff account lifecycle, session revocation and deletion of legacy accounts",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname));
    const name = "test_staff_access_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
    process.env.VERCEL_ENV = "development";
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    process.env.TTB_STAFF_PASSWORD = randomUUID();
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
    const adminPassword = randomUUID();
    await seedAdmin(db, adminPassword);
    const post = (cookie, action, data = {}) =>
      POST(
        new NextRequest("http://localhost/api/admin", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({ action, ...data }),
        }),
      );
    const login = async (id, password) => {
      const result = await post("", "login", { id, password });
      assert.equal(result.status, 200);
      return result.headers.get("set-cookie").split(";")[0];
    };
    const rejectLogin = async (id, password) => {
      const result = await post("", "login", { id, password });
      assert.equal(result.status, 401);
      assert.equal(result.headers.get("set-cookie"), null);
    };
    const a = await login("admin", adminPassword);
    const s = await login("staff", process.env.TTB_STAFF_PASSWORD);
    const id = "guide_1.bkk",
      password = randomUUID(),
      reset = randomUUID();
    const profile = {
      id,
      displayName: "ไกด์ กทม.",
      role: "staff",
      enabled: true,
    };
    const create = { ...profile, id: " GUIDE_1.BKK ", password };
    const access = db.collection("access");
    const sessions = db.collection("staffSessions");
    const list = async () => (await (await post(a, "accounts")).json()).items;
    for (const action of [
      "accounts",
      "createAccount",
      "updateAccount",
      "deleteAccount",
      "role",
    ]) {
      assert.equal((await post("", action, create)).status, 401);
      assert.equal((await post(s, action, create)).status, 403);
    }
    for (const invalid of [
      { id: "__proto__" },
      { id: "constructor" },
      { id: "Prototype" },
      { id: "toString" },
      { id: "a" },
      { id: "คนขับ" },
      { id: "/user" },
      { id: "b".repeat(41) },
      { role: "other" },
      { enabled: "true" },
      { password: "a".repeat(11) },
      { password: " ".repeat(12) },
      { password: "b".repeat(161) },
      { displayName: "a".repeat(81) },
    ]) {
      const response = await post(a, "createAccount", {
        ...create,
        ...invalid,
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, "INVALID");
    }
    assert.equal((await post(a, "createAccount", create)).status, 200);
    const first = await access.findOne({ _id: id });
    assert.match(first.passwordHash, /^scrypt-v1\$[a-f0-9]{128}$/);
    assert.ok(!JSON.stringify(first).includes(password));
    const items = await list();
    assert.deepEqual(
      items.find((u) => u.id === id),
      { id, displayName: profile.displayName, role: "staff" },
    );
    assert.doesNotMatch(
      JSON.stringify(items),
      /password|sessionVersion|credentialVersion/i,
    );
    for (const taken of [id, "admin", "staff2"]) {
      const duplicate = await post(a, "createAccount", {
        ...create,
        id: taken,
      });
      assert.equal(duplicate.status, 409);
      assert.equal((await duplicate.json()).error, "ACCOUNT_EXISTS");
    }
    await rejectLogin(id, reset);
    const one = await login(id.toUpperCase(), password);
    const stale = await sessions.findOne({ id });
    const role = { id, role: "admin", enabled: true };
    assert.equal((await post(a, "role", role)).status, 200);
    assert.equal(await sessions.countDocuments({ id }), 0);
    // An in-flight login might have inserted this obsolete session AFTER cleanup.
    await sessions.insertOne(stale);
    assert.equal((await post(one, "session")).status, 401);
    const two = await login(id, password);
    assert.equal((await post(two, "accounts")).status, 200);
    for (const target of ["Admin", id]) {
      for (const [action, fields] of [
        ["role", role],
        ["deleteAccount", {}],
        ["updateAccount", profile],
      ]) {
        assert.equal(
          (await post(two, action, { ...fields, id: target })).status,
          403,
        );
      }
    }
    assert.equal(
      (await post(a, "updateAccount", { ...profile, newId: "other" })).status,
      400,
    );
    assert.equal(
      (await post(a, "updateAccount", { ...profile, password: reset })).status,
      200,
    );
    assert.equal((await post(two, "session")).status, 401);
    assert.notEqual(
      (await access.findOne({ _id: id })).passwordHash,
      first.passwordHash,
    );
    await rejectLogin(id, password);
    const third = await login(id, reset);
    assert.equal(
      (await post(a, "updateAccount", { ...profile, enabled: false })).status,
      200,
    );
    assert.equal((await post(third, "session")).status, 401);
    assert.equal((await list()).find((u) => u.id === id).disabled, true);
    await rejectLogin(id, reset);
    assert.equal((await post(a, "updateAccount", profile)).status, 200);
    assert.equal((await post(third, "session")).status, 401);
    const fourth = await login(id, reset);
    assert.equal((await post(a, "deleteAccount", { id })).status, 200);
    assert.equal((await post(fourth, "session")).status, 401);
    const tombstone = await access.findOne({ _id: id });
    assert.ok(tombstone.deletedAt);
    assert.equal(tombstone.enabled, false);
    for (const field of ["credentialVersion", "passwordHash", "displayName"])
      assert.ok(!(field in tombstone));
    await rejectLogin(id, reset);
    assert.equal((await post(a, "role", role)).status, 400);
    assert.equal((await post(a, "updateAccount", profile)).status, 400);
    assert.equal((await post(a, "createAccount", create)).status, 409);

    assert.equal((await post(s, "session")).status, 200);
    const replacement = randomUUID();
    assert.equal(
      (
        await post(a, "updateAccount", {
          id: "staff",
          role: "viewer",
          enabled: true,
          password: replacement,
        })
      ).status,
      200,
    );
    await rejectLogin("staff", process.env.TTB_STAFF_PASSWORD);
    assert.equal((await post(s, "session")).status, 401);
    const staff = await login("staff", replacement);
    assert.equal((await post(a, "deleteAccount", { id: "staff" })).status, 200);
    assert.equal((await post(staff, "session")).status, 401);
    await rejectLogin("staff", replacement);
    await rejectLogin("staff", process.env.TTB_STAFF_PASSWORD);
    assert.equal((await post(a, "role", { ...role, id: "staff" })).status, 400);
    assert.equal(
      (await post(a, "deleteAccount", { id: "staff2" })).status,
      200,
    );
    process.env.TTB_STAFF2_PASSWORD = randomUUID();
    await rejectLogin("staff2", process.env.TTB_STAFF2_PASSWORD);
    assert.ok(
      !(await list()).some((u) => ["staff", "staff2", id].includes(u.id)),
    );
    const audit = await db
      .collection("auditLogs")
      .find({ actor: "admin" })
      .toArray();
    assert.ok(
      audit.some(
        (row) => row.action === "login" && row.outcome === "completed",
      ),
    );
    assert.ok(
      await db
        .collection("auditLogs")
        .findOne({ action: "login", outcome: "failed", code: "CREDENTIALS" }),
    );
    for (const action of [
      "createAccount",
      "updateAccount",
      "deleteAccount",
      "role",
    ])
      assert.ok(
        audit.some((row) => row.target === id && row.action === action),
      );
    for (const secret of [
      password,
      reset,
      replacement,
      first.passwordHash,
      first.credentialVersion,
    ])
      assert.ok(!JSON.stringify(audit).includes(secret));
  },
);
