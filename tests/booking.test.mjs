import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import {
  calculate,
  schedule,
  selection,
  minutes,
  amounts,
} from "../app/server/booking-rules.ts";
import { BookingStore } from "../app/server/booking-store.ts";
import { pickupDue } from "../app/fares.ts";

const rates = {
  version: 1,
  baseFare: 3000,
  extraFare: 300,
  discountEnabled: true,
  discount: 10,
  quoteMinutes: 10,
  tours: [{ active: true }, { active: true }, { active: false }],
};
const option = {
  date: "2027-01-15",
  trip: 0,
  slot: "morning",
  service: "private",
  count: 3,
  children: 1,
  extra: true,
};
const contact = {
  name: "Passenger",
  email: "test@example.com",
  locale: 1,
  accepted: true,
};
test("round once in satang, including pickup and only for WEB", () => {
  const totals = (extra, change = {}, channel = "WEB") =>
    amounts(calculate({ ...rates, ...change }, extra, channel));
  assert.equal(totals(false).total, 2700);
  assert.deepEqual(totals(true), {
    baseFare: 3000,
    pickupFee: 300,
    subtotal: 3300,
    discountPercent: 10,
    discountAmount: 330,
    total: 2970,
  });
  assert.equal(totals(true, { discount: 5 }).total, 3135);
  assert.equal(totals(true, { discountEnabled: false }).total, 3300);
  assert.equal(totals(true, {}, "ADMIN").total, 3300);
  assert.equal(totals(false, { baseFare: 1.05 }).discountAmount, 0.11);
  assert.equal(totals(false, { baseFare: 1.05 }).total, 0.94);
  assert.equal(pickupDue(totals(false).total), 1350);
  assert.equal(pickupDue(700), 350);
  assert.equal(pickupDue(1200), 600);
  assert.equal(pickupDue(100.01), 50.01);
});
test("reject invalid calendar dates, selections and insufficient capacity", () => {
  for (const patch of [
    { count: 0 },
    { count: -1 },
    { count: 1.2 },
    { count: 5 },
    { trip: -1 },
    { date: "2027-02-29" },
    { children: -1 },
    { children: 4 },
    { slot: "midnight" },
    { extra: "true" },
    { largeBags: -1 },
    { largeBags: 3 },
    { largeBags: 1.5 },
    { largeBags: "2" },
  ])
    assert.throws(() => selection({ ...option, ...patch }));
  assert.equal(selection({ ...option, count: 4 }).count, 4);
});
test("airport luggage is bound to the quote, saved and capped at two per car", async () => {
  const airport = { active: true, kind: "airport", baseFare: 700 };
  const choice = {
    ...option,
    extra: false,
    pickupId: "hotel",
    pickupAddress: "Bangkok test hotel",
  };
  for (const channel of ["WEB", "ADMIN"]) {
    const saved = {};
    const db = {
      collection: (name) => ({
        find: () => ({ toArray: async () => [] }),
        findOne: async () => saved[name] ?? null,
        insertOne: async (doc) => {
          saved[name] = doc;
        },
      }),
    };
    const store = new BookingStore(
      db,
      async () => ({ ...rates, tours: [airport, rates.tours[1]] }),
      () => new Date("2027-01-13T12:00:00Z"),
    );
    store.ready = async () => {};
    const owner = randomUUID();
    const quote = (patch) =>
      store.quote(owner, { ...choice, ...patch }, channel);
    await assert.rejects(quote({ trip: 1, largeBags: 1 }), { code: "INVALID" });
    assert.equal((await quote({})).largeBags, 0);
    assert.equal((await quote({ largeBags: 1 })).largeBags, 1);
    const { quoteId, largeBags, total } = await quote({ largeBags: 2 });
    assert.equal(largeBags, 2);
    assert.equal(total, 700);
    const form = { ...contact, quoteId, key: randomUUID() };
    await assert.rejects(
      store.book(owner, { ...form, largeBags: 1 }, channel),
      { code: "INVALID" },
    );
    const row = await store.book(owner, form, channel);
    assert.equal(row.largeBags, 2);
    assert.equal(saved.reservations.largeBags, 2);
    assert.equal(row.pickupPaymentPercent, 50);
    assert.equal(row.payment, "UNPAID");
  }
});
test("overlap is independent of route, start time and allocation source", () => {
  const prior = new Set(minutes(option.date, "08:00", "12:00"));
  assert.equal(
    minutes(option.date, "10:00", "14:00").some((m) => prior.has(m)),
    true,
  );
  assert.equal(
    minutes(option.date, "12:00", "14:00").some((m) => prior.has(m)),
    false,
  );
});
test("the 07:00 meeting accepts a 06:30 same-day booking before car preparation", () => {
  const { cutoffAt, meetingAt } = schedule(option);
  assert.ok(cutoffAt > new Date("2027-01-15T06:30:00+07:00"));
  assert.equal(+meetingAt - +cutoffAt, 15 * 60_000);
});

// Explicitly opt in and always use a fresh, uniquely named test database.
const uri = process.env.BOOKING_TEST_URI;
test(
  "HTTP guest ownership, verified grants, staff roles and safe receipts",
  { skip: !uri },
  async (t) => {
    const dbName = "test_booking_http_" + randomUUID().replaceAll("-", "");
    const client = new MongoClient(uri, {
      dbName,
      serverSelectionTimeoutMS: 5000,
    });
    const db = client.db();
    assert.equal(db.databaseName, dbName);
    globalThis.timeTourClient = client;
    const oldSecret = process.env.TTB_JWT_SECRET;
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    t.after(async () => {
      delete globalThis.timeTourClient;
      if (oldSecret !== undefined) process.env.TTB_JWT_SECRET = oldSecret;
      else delete process.env.TTB_JWT_SECRET;
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { NextRequest } = await import("next/server.js");
    const { db: routeDb } = await import("../app/server/db.ts");
    assert.equal(
      routeDb.databaseName,
      dbName,
      "Refusing to run against a non-test database",
    );
    const { POST } = await import("../app/api/trips/route.ts");
    const { digest, guestToken, staffToken, login } =
      await import("../app/server/auth.ts");
    const { updateVerifiedEmail } = await import("../app/server/booking.ts");
    async function post(action, data = {}, cookie = "") {
      const res = await POST(
        new NextRequest("http://localhost/api/trips", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({ action, ...data }),
        }),
      );
      return {
        status: res.status,
        body: await res.json(),
        cookie: res.headers.get("set-cookie"),
      };
    }
    const guest = await post("list");
    assert.match(guest.cookie, /HttpOnly/i);
    const original = guest.cookie.split(";")[0];
    const guest2 = randomUUID(),
      other = "tourGuest=" + (await guestToken(guest2));
    const choice = {
      ...option,
      extra: false,
      pickupId: "1",
      date: new Date(Date.now() + 86400000 * 18).toISOString().slice(0, 10),
    };
    const { body: q } = await post(
      "quote",
      { ...choice, channel: "ADMIN" },
      original,
    );
    assert.equal(q.total, 2700);
    const data = {
      ...contact,
      quoteId: q.quoteId,
      key: randomUUID(),
      total: 1,
    };
    assert.equal((await post("book", data, other)).status, 409);
    const {
      body: { row, ref },
    } = await post("book", data, original);
    assert.equal(row.total, 2700);
    for (const key of [
      "key",
      "owner",
      "requestHash",
      "email",
      "locks",
      "events",
    ])
      assert.equal(key in row, false);
    assert.equal((await post("lookup", { ref }, other)).status, 404);
    assert.equal(
      (await post("notificationLocale", { ref, locale: 0 }, other)).status,
      404,
    );
    const changed = await post(
      "notificationLocale",
      { ref, locale: 0 },
      original,
    );
    assert.equal(changed.body.row.notificationLocale, "en-GB");
    assert.equal(changed.body.row.scheduleVersion, 1);
    assert.equal(
      (await db.collection("reservations").findOne({ ref })).events.length,
      1,
    );
    assert.equal(
      (await post("requestChange", { ref, request: "cancel" }, other)).status,
      404,
    );
    assert.equal((await post("cancel", { ref }, original)).status, 403);
    const expiresAt = new Date(Date.now() + 60000);
    await db
      .collection("guestGrants")
      .insertOne({ owner: guest2, ref, expiresAt });
    assert.equal((await post("lookup", { ref }, other)).body.row.ref, ref);
    assert.equal(
      (await post("lookup", { ref }, "tourGuest=" + guest2)).status,
      401,
    );
    assert.equal(
      (
        await post(
          "requestChange",
          { ref, request: "reschedule", reason: "Train delayed" },
          other,
        )
      ).status,
      200,
    );
    await updateVerifiedEmail(guest2, ref, "corrected@example.com");
    const token = (randomUUID() + randomUUID()).replaceAll("-", "");
    const _id = digest(token),
      developer = "ttbStaff=" + (await staffToken(token));
    await db
      .collection("staffSessions")
      .insertOne({ _id, id: "developer", expiresAt });
    assert.equal((await post("adminList", {}, developer)).status, 403);
    const { seedAdmin } = await import("../app/server/admin-credentials.ts");
    const password = randomUUID();
    await seedAdmin(db, password);
    const adminToken = await login("admin", password);
    assert.ok(adminToken);
    const admin = "ttbStaff=" + adminToken;
    const {
      body: { rows },
    } = await post("adminList", {}, admin);
    assert.equal(rows[0].email, "corrected@example.com");
    assert.equal(rows[0].changeReason, "Train delayed");
    for (const key of ["key", "owner", "requestHash", "locks", "events"])
      assert.equal(key in rows[0], false);
    assert.equal(
      (await post("cancel", { ref, environment: "Production" }, admin)).status,
      403,
    );
    assert.equal(
      (await post("cancel", { ref, reason: "Guest request" }, admin)).body
        .status,
      "CANCELLED",
    );
    await db
      .collection("guestGrants")
      .updateOne({ ref }, { $set: { expiresAt: new Date(0) } });
    assert.equal((await post("lookup", { ref }, other)).status, 404);
  },
);
test(
  "isolated Mongo booking and allocation races",
  { skip: !uri },
  async (t) => {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 5000,
      monitorCommands: true,
    });
    const db = client.db("test_booking_" + randomUUID().replaceAll("-", ""));
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    let now = new Date("2027-01-13T12:00:00Z");
    const policy = { ...rates };
    const store = new BookingStore(
      db,
      async () => policy,
      () => now,
    );
    const a = randomUUID(),
      b = randomUUID();
    const quote = (owner = a, input = {}, channel = "WEB") =>
      store.quote(owner, { ...option, ...input }, channel);
    const book = (owner, quoteId, key = randomUUID(), more = {}) =>
      store.book(owner, { ...contact, key, quoteId, ...more }, "WEB");
    const legacy = {
      ...option,
      ref: "TTB-DEMO-001",
      owner: a,
      key: randomUUID(),
      date: "2027-01-24",
      email: "legacy@example.com",
      total: 2970,
      status: "CONFIRMED",
      createdAt: now,
      locale: "th-TH",
    };
    await db.collection("bookings").insertOne({ ...legacy, count: 0 });
    await db.collection("bookings").createIndex({ date: 1 }, { unique: true });

    await t.test(
      "old records survive, continue to lock inventory and load once",
      async () => {
        const migrations = db.collection("migrations");
        const fresh = () =>
          new BookingStore(
            db,
            async () => policy,
            () => now,
          );
        await assert.rejects(store.rows(), { name: "ZodError" });
        assert.equal(await migrations.countDocuments(), 0);
        await db
          .collection("bookings")
          .updateOne({ ref: legacy.ref }, { $set: { count: legacy.count } });
        const [[row], parallel] = await Promise.all([
          store.rows({ owner: a }),
          fresh().rows({ owner: a }),
        ]);
        assert.equal(parallel.length, 1);
        assert.equal(await migrations.countDocuments(), 1);
        assert.equal(row.events.length, 1);
        assert.equal(row.total, 2970);
        assert.equal(row.events[0]?.event, "BOOKING_CONFIRMED");
        assert.deepEqual(row.events[0].at, legacy.createdAt);
        assert.equal((await quote(a, { date: legacy.date })).available, false);
        await db.collection("bookings").insertOne({
          ...legacy,
          ref: "TTB-LATE-001",
          key: randomUUID(),
          date: "2027-01-29",
        });
        const commands = [];
        const track = ({ commandName, command }) =>
          commands.push([commandName, command[commandName]]);
        client.on("commandStarted", track);
        const rows = await fresh().rows({ owner: a });
        client.off("commandStarted", track);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].ref, legacy.ref);
        assert.equal(
          commands.some(([, name]) => name === "bookings"),
          false,
        );
        for (const target of ["reservations", "quotes"])
          assert.ok(
            commands.some(
              ([op, name]) => op === "createIndexes" && name === target,
            ),
          );
        const hello = await db.command({ hello: 1 });
        if (hello.setName || hello.msg === "isdbgrid")
          assert.ok(
            commands.some(
              ([op, name]) => op === "update" && name === "vehicles",
            ),
          );
        assert.equal(
          (await db.collection("bookings").findOne({ ref: legacy.ref })).date,
          legacy.date,
        );
      },
    );
    await t.test(
      "reject shared services, past dates, disabled tours and closed rounds",
      async () => {
        await assert.rejects(quote(a, { service: "shared" }), {
          name: "ZodError",
        });
        assert.equal((await quote(a, { date: "2027-01-12" })).status, "CLOSED");
        assert.equal((await quote(a, { trip: 2 })).status, "CLOSED");
        const q = await quote();
        await store.departure({ ...option, closed: true }, "ops");
        assert.equal((await quote()).status, "CLOSED");
        await assert.rejects(book(a, q.quoteId), { code: "CLOSED" });
        await store.departure({ ...option, closed: false }, "ops");
      },
    );
    await t.test(
      "stale quote, expired quote and mismatched owner never allocate",
      async () => {
        const q = await quote();
        assert.equal(q.total, 2970);
        assert.equal((await quote(a, {}, "ADMIN")).total, 3300);
        await assert.rejects(book(b, q.quoteId), { code: "QUOTE_EXPIRED" });
        await assert.rejects(
          book(a, q.quoteId, randomUUID(), { extra: false }),
          { code: "INVALID" },
        );
        policy.discount = 5;
        policy.version++;
        await assert.rejects(book(a, q.quoteId), {
          code: "PRICE_CHANGED",
          details: { previousTotal: 2970, total: 3135 },
        });
        policy.discount = 10;
        policy.version++;
        now = new Date(+now + 601000);
        await assert.rejects(book(a, q.quoteId), { code: "QUOTE_EXPIRED" });
        assert.equal((await quote()).available, true);
      },
    );
    await t.test(
      "same-day booking and repeated guest requests do not duplicate events",
      async () => {
        const sameDay = new Date("2027-01-14T06:30:00+07:00");
        const service = new BookingStore(
          db,
          async () => policy,
          () => sameDay,
        );
        const q = await service.quote(a, { ...option, date: "2027-01-14" });
        const row = await service.book(
          a,
          { ...contact, quoteId: q.quoteId, key: randomUUID() },
          "WEB",
        );
        assert.equal(row.meetTime, "07:00");
        assert.deepEqual(row.acceptedAt, sameDay);
        const request = { request: "reschedule", reason: "Change of plans" };
        await Promise.all([
          service.requestChange(row, request),
          service.requestChange(row, request),
        ]);
        assert.equal(
          (await service.rows({ ref: row.ref }))[0].events.length,
          2,
        );
        await assert.rejects(
          service.reschedule(
            { date: row.date, ref: row.ref, key: randomUUID() },
            "ops",
          ),
          { code: "UNCHANGED" },
        );
        await service.decline(row.ref, "ops");
        assert.equal(
          (await service.rows({ ref: row.ref }))[0].changeRequested,
          undefined,
        );
      },
    );
    let ref;
    await t.test(
      "one winner across tours and slots, retries return original result",
      async () => {
        const [q1, q2] = await Promise.all([
          quote(a),
          quote(b, { trip: 1, slot: "late" }),
        ]);
        const key = randomUUID();
        const results = await Promise.allSettled([
          book(a, q1.quoteId, key),
          book(b, q2.quoteId, key),
        ]);
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(
          results.find((r) => r.status === "rejected").reason.code,
          "SOLD_OUT",
        );
        const row = results.find((r) => r.status === "fulfilled").value;
        ref = row.ref;
        assert.equal(row.total, 2970);
        assert.equal((await quote()).alternativeDate, "2027-01-16");
        assert.equal(
          (await store.rows({ owner: row.owner === a ? b : a, ref })).length,
          0,
        );
        now = new Date(+now + 601000);
        policy.discount = 5;
        policy.version++;
        assert.equal((await book(row.owner, row.quoteId, key)).ref, ref);
        await assert.rejects(
          book(row.owner, row.quoteId, key, { email: "other@example.com" }),
          { code: "KEY_REUSED" },
        );
        await assert.rejects(book(row.owner, row.quoteId, key, { count: 4 }), {
          code: "KEY_REUSED",
        });
        assert.equal((await store.rows({ ref }))[0].total, 2970);
      },
    );
    await t.test(
      "reschedule safely, cancel once and keep the original resource on a failed move",
      async () => {
        await assert.rejects(
          store.reschedule(
            { ref, date: legacy.date, key: randomUUID() },
            "ops",
          ),
          { code: "SOLD_OUT" },
        );
        assert.equal((await quote()).available, false);
        const move = { ref, date: "2027-01-16", key: randomUUID() };
        const moved = await Promise.all([
          store.reschedule(move, "ops"),
          store.reschedule(move, "ops"),
        ]);
        assert.equal(moved[0].total, 2970);
        assert.equal(moved[1].scheduleVersion, 2);
        assert.equal((await quote()).available, true);
        await Promise.all([
          store.cancel(ref, "ops", "Requested by guest"),
          store.cancel(ref, "ops", "Requested by guest"),
        ]);
        const [row] = await store.rows({ ref });
        assert.equal(
          row.events.filter((e) => e.event === "BOOKING_CANCELLED").length,
          1,
        );
        assert.equal(row.cancellationReason, "Requested by guest");
        assert.equal((await quote(a, { date: move.date })).available, true);
      },
    );
    await t.test(
      "failed insert never holds the car or commits the vehicle version",
      async () => {
        const trip = { date: "2027-01-26" };
        const q = await quote(a, trip);
        const before = await db.collection("vehicles").findOne({ _id: "car1" });
        await db.command({
          collMod: "reservations",
          validator: { date: { $ne: trip.date } },
        });
        try {
          await assert.rejects(book(a, q.quoteId), { code: 121 });
          assert.deepEqual(
            await db.collection("vehicles").findOne({ _id: "car1" }),
            before,
          );
          assert.equal((await quote(a, trip)).available, true);
          assert.equal(
            await db
              .collection("reservations")
              .countDocuments({ date: trip.date }),
            0,
          );
        } finally {
          await db.command({ collMod: "reservations", validator: {} });
        }
      },
    );
    await t.test(
      "admin booking excludes web discount, keeps customer locale and audits changes",
      async () => {
        const q = await quote("admin:ops", { date: "2027-01-25" }, "ADMIN");
        const row = await store.book(
          "admin:ops",
          { ...contact, quoteId: q.quoteId, key: randomUUID() },
          "ADMIN",
          "ops",
        );
        assert.equal(row.total, 3300);
        assert.equal(row.notificationLocale, "th-TH");
        assert.equal(row.events[0].staffId, "ops");
        const move = {
          ref: row.ref,
          date: row.date,
          extra: false,
          key: randomUUID(),
        };
        await assert.rejects(store.reschedule(move, "ops"), {
          code: "PRICE_CHANGED",
          details: { previousTotal: 3300, total: 3000 },
        });
        assert.equal(
          (await store.reschedule({ ...move, acceptedTotal: 3000 }, "ops"))
            .total,
          3000,
        );
      },
    );
    await t.test(
      "changing the main route invalidates open quotes even when the fare is unchanged",
      async (t) => {
        const original = policy.tours;
        t.after(() => {
          policy.tours = original;
        });
        policy.tours = [
          { active: true, name: ["Trip", "ทริป"], stops: [["Market", "ตลาด"]] },
        ];
        const q = await quote(a, { date: "2027-03-10" });
        policy.tours[0].stops = [["Park", "สวน"]];
        await assert.rejects(book(a, q.quoteId), { code: "PRICE_CHANGED" });
      },
    );
    await t.test(
      "published slots remain reserved after schedule edits and reschedules respect current minimum days",
      async (t) => {
        const original = policy.tours;
        t.after(() => {
          policy.tours = original;
        });
        const day = "2027-02-22";
        const fresh = await quote(a, { date: day });
        const reservation = await book(a, fresh.quoteId);
        policy.tours = [
          {
            active: true,
            departures: ["20:00", "21:00"],
            durationMinutes: 60,
            minDays: 2,
          },
        ];
        await t.test(
          "cannot quote a disjoint time under the same occupied slot",
          async () => {
            assert.equal((await quote(a, { date: day })).status, "SOLD_OUT");
          },
        );
        await t.test(
          "cannot move a single day into a multi-day-only tour",
          async () => {
            await assert.rejects(
              store.reschedule(
                { date: "2027-02-23", ref: reservation.ref, key: randomUUID() },
                "ops",
              ),
              { code: "MIN_DAYS" },
            );
          },
        );
      },
    );
    await t.test(
      "staff allocation, private tours and maintenance all contend for the same car",
      async () => {
        const block = {
          date: option.date,
          start: "08:00",
          end: "12:00",
          kind: "maintenance",
        };
        const q = await quote();
        const { id } = await store.block(block, "ops");
        await assert.rejects(
          store.block(
            { ...block, start: "10:00", end: "14:00", kind: "maintenance" },
            "ops",
          ),
          { code: "SOLD_OUT" },
        );
        await assert.rejects(book(a, q.quoteId), { code: "SOLD_OUT" });
        assert.equal((await quote(a, { trip: 1 })).available, false);
        await store.unblock(id, "ops");
        const key = randomUUID();
        const [first, retry] = await Promise.all([
          book(a, q.quoteId, key),
          book(a, q.quoteId, key),
        ]);
        assert.equal(first.ref, retry.ref);
        await assert.rejects(book(a, q.quoteId), { code: "QUOTE_USED" });
        await assert.rejects(store.block(block, "ops"), { code: "SOLD_OUT" });
      },
    );
  },
);
