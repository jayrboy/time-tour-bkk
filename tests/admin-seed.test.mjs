import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server.js";

test(
  "admin seed is idempotent, uses the database and revokes only previous admin sessions on rotation",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    const name = "test_admin_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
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
    const { login, staff, users } = await import("../app/server/auth.ts");
    const read = (jwt) =>
      staff(
        new NextRequest("http://localhost/", {
          headers: { cookie: "ttbStaff=" + jwt },
        }),
      );
    const password = randomUUID();
    const nextPassword = randomUUID();
    process.env.TTB_ADMIN_PASSWORD = password;
    assert.equal(await login("admin", password), null);
    const { seedAdmin } = await import("../app/server/admin-credentials.ts");
    const access = db.collection("uatAccess");
    await assert.rejects(seedAdmin(db, ""));
    assert.equal(await seedAdmin(db, password), "created");
    const record = await access.findOne({ _id: "admin" });
    assert.equal(record.role, "admin");
    assert.equal(record.enabled, true);
    assert.ok(record.passwordHash);
    assert.ok(!JSON.stringify(record).includes(password));
    const admin = { id: "admin", role: "admin" };
    assert.deepEqual(
      (await users()).find((user) => user.id === "admin"),
      admin,
    );
    delete process.env.TTB_ADMIN_PASSWORD;
    const first = await login("admin", password);
    assert.deepEqual(await read(first), admin);
    assert.equal(await seedAdmin(db, nextPassword), "unchanged");
    assert.deepEqual(await access.findOne({ _id: "admin" }), record);
    assert.deepEqual(await read(first), admin);
    process.env.TTB_STAFF_PASSWORD = randomUUID();
    const other = await login("staff", process.env.TTB_STAFF_PASSWORD);
    assert.equal(await seedAdmin(db, nextPassword, true), "rotated");
    assert.equal(await read(first), null);
    assert.equal((await read(other)).role, "staff");
    assert.equal(await login("admin", password), null);
    const fresh = await login("admin", nextPassword);
    assert.deepEqual(await read(fresh), admin);
    await access.updateOne({ _id: "admin" }, { $set: { enabled: false } });
    assert.equal(await seedAdmin(db, password), "unchanged");
    assert.equal(await login("admin", nextPassword), null);
    assert.equal(await read(fresh), null);
    assert.equal(await access.countDocuments({ _id: "admin" }), 1);
  },
);
