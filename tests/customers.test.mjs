import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server.js";

test(
  "Only admins can read customer analytics and lifetime history",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname));
    const name = "test_customers_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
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
    const adminPassword = randomUUID();
    await seedAdmin(db, adminPassword);
    const post = (cookie, action, values = {}) =>
      POST(
        new NextRequest("http://localhost/api/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({ action, ...values }),
        }),
      );
    const signIn = async (id) => {
      const password = id === "admin" ? adminPassword : randomUUID();
      if (id !== "admin")
        process.env["TTB_" + id.toUpperCase() + "_PASSWORD"] = password;
      const response = await post("", "login", { id, password });
      assert.equal(response.status, 200);
      return response.headers.get("set-cookie").split(";")[0];
    };
    const admin = await signIn("admin");
    const email = "cat+guest@example.com";
    for (const cookie of [
      "",
      await signIn("staff"),
      await signIn("viewer"),
      await signIn("developer"),
    ]) {
      for (const action of [
        "customers",
        "customerHistory",
        "audit",
        "auditFile",
      ])
        assert.equal(
          (await post(cookie, action, { email })).status,
          cookie ? 403 : 401,
        );
    }
    const read = async (action, values) => {
      const res = await post(admin, action, values);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return res.json();
    };
    const report = (filters) => read("customers", filters);
    const history = (filters) => read("customerHistory", { email, ...filters });
    for (const filters of [
      { page: 0 },
      { page: 1.5 },
      { page: "1" },
      { search: { $ne: "" } },
      { search: "x".repeat(255) },
      { from: "2026-02-29" },
      { to: "today" },
      { from: "2026-03-10", to: "2026-03-09" },
    ])
      assert.equal((await post(admin, "customers", filters)).status, 400);
    for (const filters of [
      {},
      { email: "bad" },
      { email: { $regex: ".*" } },
      { email, page: -1 },
    ]) {
      assert.equal((await post(admin, "customerHistory", filters)).status, 400);
    }
    const empty = await report();
    assert.deepEqual(empty, {
      items: [],
      page: 1,
      pageSize: 20,
      summary: {
        customers: 0,
        repeat: 0,
        confirmed: 0,
        cancelled: 0,
        passengers: 0,
        value: 0,
        web: 0,
        admin: 0,
        popular: [],
      },
    });
    assert.deepEqual(await history(), {
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    const rows = db.collection("reservations");
    const row = (ref, at, patch = {}) => ({
      kind: "booking",
      status: "CONFIRMED",
      channel: "WEB",
      trip: 0,
      ref: "TTB-" + ref,
      date: "2027-02-10",
      createdAt: new Date(at),
      name: "Cat",
      email,
      phone: "0801234567",
      locale: "en-GB",
      count: 2,
      children: 1,
      days: 2,
      price: { total: 12345 },
      tourName: ["Historic route", "เส้นทางเก่า"],
      owner: "hidden-owner",
      phoneToken: "hidden-token",
      pickupAddress: "hidden-address",
      events: [{ hash: "hidden-hash" }],
      ...patch,
    });
    await rows.insertMany([
      row("BEFORE", "2026-01-31T16:59:59.999Z", { name: "January" }),
      row("AA0001", "2026-01-31T17:00:00.000Z", {
        name: "Cat [.*]",
        email: "  CAT+Guest@EXAMPLE.COM  ",
      }),
      row("AA0002", "2026-02-01T04:30:00.000Z", {
        count: 3,
        channel: "ADMIN",
        price: { total: 20001 },
        planName: ["Sky", "ฟ้า"],
      }),
      row("AA0003", "2026-02-01T16:59:59.999Z", {
        name: "แคท",
        locale: "th-TH",
        phone: "0800000000",
        status: "CANCELLED",
        trip: 1,
      }),
      row("AFTER0", "2026-02-01T17:00:00.000Z", { name: "Tomorrow" }),
      row("BB0001", "2026-02-01T09:00:00.000Z", {
        email: "other@example.com",
        trip: 1,
        name: "Other",
        phone: "0862222222",
        status: "CANCELLED",
      }),
      row("XX0001", "2026-02-01T09:00:00.000Z", { kind: "maintenance" }),
      row("XX0002", "2026-02-01T09:00:00.000Z", { email: "  " }),
    ]);
    const day = { from: "2026-02-01", to: "2026-02-01" };
    const dayReport = await report(day);
    assert.deepEqual(dayReport.summary, {
      customers: 2,
      repeat: 1,
      confirmed: 2,
      cancelled: 2,
      passengers: 5,
      value: 323.46,
      web: 1,
      admin: 1,
      popular: [
        { trip: 0, name: ["Historic route", "เส้นทางเก่า"], bookings: 2 },
      ],
    });
    assert.deepEqual(dayReport.items[0], {
      email,
      name: "แคท",
      phone: "0800000000",
      locale: "th-TH",
      firstBookedAt: "2026-01-31T17:00:00.000Z",
      lastBookedAt: "2026-02-01T16:59:59.999Z",
      confirmed: 2,
      cancelled: 1,
      passengers: 5,
      value: 323.46,
    });
    assert.equal(dayReport.items[1].value, 0);
    for (const search of [
      " CAt+guest@ ",
      "0801234",
      "ttb-aa0001",
      "แคท",
      "[.*]",
    ]) {
      const result = await report({ ...day, search });
      assert.deepEqual(result.items, [dayReport.items[0]]);
      assert.equal(result.summary.customers, 1);
      assert.equal(result.summary.cancelled, 1);
    }
    assert.deepEqual(await report({ ...day, search: "January" }), empty);
    assert.deepEqual(await report({ ...day, search: "$email" }), empty);
    const all = await history({ email: email.toUpperCase(), ...day });
    assert.equal(all.total, 5);
    assert.equal(all.items.at(-1).ref, "TTB-BEFORE");
    assert.equal(all.items[1].status, "CANCELLED");
    assert.deepEqual(all.items[2], {
      ref: "TTB-AA0002",
      date: "2027-02-10",
      createdAt: "2026-02-01T04:30:00.000Z",
      days: 2,
      trip: 0,
      tourName: ["Historic route", "เส้นทางเก่า"],
      planName: ["Sky", "ฟ้า"],
      count: 3,
      children: 1,
      channel: "ADMIN",
      status: "CONFIRMED",
      total: 200.01,
    });
    assert.doesNotMatch(JSON.stringify([dayReport, all]), /hidden-/);

    const extra = Array.from({ length: 22 }, (_, i) =>
      row("GUEST" + i, "2026-02-02T00:00:00Z", {
        email: "guest" + i + "@example.com",
        trip: i % 6,
      }),
    );
    const lifetime = Array.from({ length: 21 }, (_, i) =>
      row("LOOP" + i, "2026-02-02T01:00:00Z", { trip: 1 }),
    );
    for (const item of lifetime) {
      delete item.days;
      delete item.tourName;
      delete item.channel;
      delete item.children;
    }
    await rows.insertMany([...extra, ...lifetime]);
    const first = await report(),
      second = await report({ page: 2 });
    assert.equal(first.summary.customers, 24);
    assert.equal(first.items.length, 20);
    assert.equal(second.items.length, 4);
    assert.deepEqual(first.summary, second.summary);
    assert.equal(
      new Set([...first.items, ...second.items].map((item) => item.email)).size,
      24,
    );
    assert.equal(first.summary.popular.length, 5);
    assert.equal(first.summary.popular[0].trip, 1);
    assert.equal(first.summary.popular[0].name.length, 2);
    const requestId = randomUUID();
    const event = {
      operation: "customers.xlsx",
      requestId,
      count: 24,
      outcome: "started",
    };
    for (const override of [
      { actor: "someone" },
      { count: -1 },
      { operation: "publish" },
      { requestId: email },
      { query: email },
    ])
      assert.equal(
        (await post(admin, "auditFile", { ...event, ...override })).status,
        400,
      );
    await read("auditFile", event);
    const batch = await report({ export: true, requestId });
    assert.deepEqual(batch.items, [...first.items, ...second.items]);
    await read("auditFile", { ...event, outcome: "completed" });
    const actions = await read("audit", { search: requestId });
    assert.equal(
      (await read("audit", { search: actions.items[0]._id })).items.length,
      1,
    );
    assert.deepEqual(
      actions.items.map((r) => [r.actor, r.source, r.outcome, r.count]),
      [
        ["admin", "browser", "completed", 24],
        ["admin", "server", "completed", 24],
        ["admin", "browser", "started", 24],
      ],
    );
    assert.equal(
      (await read("audit", { search: requestId, outcome: "started" })).items
        .length,
      1,
    );
    assert.equal((await read("audit", { search: ".*" })).items.length, 0);
    const audit = db.collection("auditLogs");
    const sample = {
      actor: "demo",
      action: "email",
      target: "v1",
      environment: "UAT",
      reason: email,
    };
    await audit.insertMany([
      { ...sample, createdAt: new Date("2025-02-15T16:59:59Z") },
      { ...sample, createdAt: new Date("2025-02-15T17:00:00Z") },
      { ...sample, createdAt: new Date("2025-02-16T16:59:59Z") },
      { ...sample, createdAt: new Date("2025-02-16T17:00:00Z") },
      {
        ...sample,
        createdAt: new Date("2025-02-16T16:59:59Z"),
        environment: "other",
      },
    ]);
    const matching = await read("audit", {
      from: "2025-02-16",
      to: "2025-02-16",
      outcome: "completed",
      search: "DEMO",
    });
    assert.equal(matching.items.length, 2);
    assert.ok(!JSON.stringify(matching).includes(email));
    const recorded = await audit.find({ source: { $exists: true } }).toArray();
    assert.ok(!JSON.stringify(recorded).includes(email));
    assert.ok(!JSON.stringify(recorded).includes(adminPassword));
    assert.ok(
      recorded.some((r) => r.outcome === "failed" && r.code === "INVALID"),
    );
    const pageOne = await history(),
      pageTwo = await history({ page: 2 });
    assert.equal(pageOne.total, 26);
    assert.equal(pageOne.items.length, 20);
    assert.equal(pageTwo.items.length, 6);
    assert.equal(pageOne.items[0].days, 1);
    assert.equal(pageOne.items[0].channel, "WEB");
    assert.equal(pageOne.items[0].children, 0);
    assert.equal(pageOne.items[0].tourName.length, 2);
    assert.equal(
      new Set([...pageOne.items, ...pageTwo.items].map((item) => item.ref))
        .size,
      26,
    );
  },
);
