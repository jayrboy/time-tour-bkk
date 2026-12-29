import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server.js";
import sharp from "sharp";
import {
  newTour,
  normalizeTour,
  tourValidation,
  tourTimes,
} from "../app/tour-catalog.ts";
import { createClient } from "../app/server/mongo-config.ts";

test("legacy tour defaults, clock bounds and pool ceilings", async () => {
  const seed = normalizeTour({ name: ["Historical", "เดิม"] }, 0);
  assert.equal(seed.points.length, 3);
  assert.deepEqual(tourTimes("morning", seed), {
    meetTime: "07:30",
    departureTime: "07:30",
    returnTime: "16:00",
  });
  assert.equal(tourValidation(seed), null);
  for (const patch of [
    { departures: ["04:30", "19:10"] },
    { active: true, archived: true },
    { discount: 0.001 },
    { baseFare: 0 },
    { points: [] },
    { maxPassengers: 5 },
  ]) {
    assert.ok(tourValidation({ ...seed, ...patch }));
  }
  const c = createClient(
    "mongodb+srv://pool.example.invalid/timetourbkk?maxPoolSize=250&minPoolSize=15&waitQueueTimeoutMS=0",
    "remote",
  );
  assert.equal(c.options.maxPoolSize, 3);
  assert.equal(c.options.minPoolSize, 0);
  assert.equal(c.options.waitQueueTimeoutMS, 3000);
  await c.close();
});

test(
  "catalogue, storage, bookings and stable references",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname));
    const name = "test_catalog_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    const { client, db } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { saveRevision, getPublicConfig, defaults, settings } =
      await import("../app/server/settings.ts");
    const { storageStatus, reserveImage } =
      await import("../app/server/storage.ts");
    const { reservations } = await import("../app/server/booking.ts");
    const { POST } = await import("../app/api/tour-images/route.ts");
    const { GET } = await import("../app/api/tour-images/[id]/route.ts");
    const { digest, staffToken } = await import("../app/server/auth.ts");
    const admin = { id: "admin", role: "admin" };
    const token = randomUUID(),
      credentialVersion = randomUUID();
    await db.collection("access").insertOne({
      _id: "admin",
      role: "admin",
      enabled: true,
      credentialVersion,
    });
    await db.collection("staffSessions").insertOne({
      _id: digest(token),
      id: "admin",
      credentialVersion,
      expiresAt: new Date(Date.now() + 60000),
    });
    const cookie = "ttbStaff=" + (await staffToken(token));
    async function upload(bytes, auth = cookie) {
      const body = new FormData();
      body.set("file", new File([bytes], "tour.jpg", { type: "image/jpeg" }));
      return POST(
        new NextRequest("http://localhost/api/tour-images", {
          method: "POST",
          body,
          headers: { cookie: auth, "X-TTB-Upload": "1" },
        }),
      );
    }
    const file = readFileSync("public/bangkok.jpg");
    assert.equal((await upload(file, "")).status, 403);
    assert.equal(
      (
        await upload(
          '<svg width="32" height="32" xmlns="http://www.w3.org/2000/svg"/>',
        )
      ).status,
      415,
    );
    const [a, b] = await Promise.all([upload(file), upload(file)]);
    assert.equal(a.status, 200);
    const { image } = await a.json();
    assert.equal((await b.json()).image, image);
    const id = image.split("/").at(-1);
    const retrieved = await GET(new Request("http://localhost" + image), {
      params: Promise.resolve({ id }),
    });
    assert.equal(retrieved.headers.get("content-type"), "image/webp");
    const content = Buffer.from(await retrieved.arrayBuffer());
    assert.equal((await sharp(content).metadata()).format, "webp");
    const stats = await storageStatus();
    assert.equal(stats.imageBytes, content.length);
    assert.ok(stats.dataBytes > 0);
    assert.equal(stats.maxPoolSize, 3);
    // A previously published catalogue has its own arrays, even when empty.
    const previous = structuredClone(defaults);
    previous.provinces = previous.provinces.filter(
      (p) => p.id !== "nonthaburi",
    );
    previous.tours = previous.tours.slice(0, 11);
    previous.tours[0].plans = previous.tours[0].plans.slice(0, 1);
    previous.tours[0].gallery = [image];
    await db
      .collection("configVersions")
      .insertOne({ _id: 1, values: previous });
    const expanded = await settings();
    assert.equal(expanded.tours.length, 13);
    assert.equal(expanded.provinces.at(-1).id, "nonthaburi");
    assert.equal(expanded.tours[0].plans.at(-1).id, "ayothaya-market");
    assert.equal(expanded.tours[0].gallery[0], image);
    assert.equal(expanded.tours[0].gallery.length, 3);
    const legacy = defaults.tours
      .slice(0, 3)
      .map(({ name, active, stops }) => ({
        name,
        active,
        stops,
      }));
    await db.collection("configVersions").insertOne({
      _id: 2,
      values: {
        ...defaults,
        tours: legacy,
        provinces: undefined,
        pickups: undefined,
      },
    });
    const { tours } = await settings();
    assert.equal(tours.length, 13);
    const added = {
      ...newTour(tours.length),
      provinceId: "bangkok",
      kind: "bangkok",
      name: ["Hills", "ภูเขา"],
      place: ["Province", "จังหวัด"],
      stops: [["Park", "สวน"]],
      image,
      order: 0,
      departures: ["06:00", "07:00"],
      durationMinutes: 360,
      maxPassengers: 2,
      baseFare: 2500,
      discount: 20,
      active: true,
    };
    const write = (version, rows) =>
      saveRevision(admin, "publish", {
        version,
        patch: { tours: rows },
        reason: "catalog test",
      });
    await assert.rejects(write(2, [...tours, { ...added, id: 1 }]));
    await assert.rejects(
      write(2, [
        ...tours,
        { ...added, image: "/api/tour-images/" + "f".repeat(64) },
      ]),
    );
    await write(2, [...tours, added]);
    const published = await getPublicConfig();
    assert.equal(published.tours[added.id].name[0], "Hills");
    assert.equal(published.tours[0].place[0], "Ayutthaya");
    assert.equal(published.emailLive, false);
    const owner = randomUUID(),
      choice = {
        date: "2098-05-03",
        slot: "morning",
        count: 2,
        trip: added.id,
        extra: false,
        service: "private",
      };
    await assert.rejects(reservations.quote(owner, { ...choice, count: 3 }), {
      code: "CAPACITY",
    });
    for (const [trip, slot] of [
      [11, "ten-thirty"],
      [12, "last"],
    ]) {
      const short = await reservations.quote(owner, { ...choice, trip, slot });
      assert.equal(short.total, 1200);
      assert.equal(short.discountAmount, 0);
      assert.equal(short.meetTime, "10:30");
      assert.equal(short.returnTime, "17:30");
    }
    const closed = await reservations.quote(owner, {
      ...choice,
      trip: 12,
      slot: "ten-thirty",
    });
    assert.equal(closed.status, "CLOSED");
    assert.equal(closed.quoteId, undefined);
    const market = await reservations.quote(owner, {
      ...choice,
      trip: 0,
      planId: "ayothaya-market",
    });
    assert.match(market.planName[1], /ตลาดน้ำอโยธยา/);
    assert.equal(market.returnTime, "16:00");
    const initial = await reservations.quote(owner, choice);
    assert.equal(initial.total, 2500);
    assert.equal(initial.meetTime, "05:30");
    assert.equal(initial.returnTime, "11:30");
    assert.equal(
      (await reservations.quote(owner, choice, "ADMIN")).total,
      2500,
    );
    const contact = {
      name: "Sample",
      email: "sample@example.invalid",
      locale: 1,
      accepted: true,
      key: randomUUID(),
    };
    await write(3, [...tours, { ...added, durationMinutes: 420 }]);
    await assert.rejects(
      reservations.book(owner, { ...contact, quoteId: initial.quoteId }, "WEB"),
      { code: "PRICE_CHANGED" },
    );
    const quote = await reservations.quote(owner, choice);
    const booked = await reservations.book(
      owner,
      { ...contact, quoteId: quote.quoteId },
      "WEB",
    );
    assert.equal(booked.returnTime, "12:30");
    assert.equal(booked.locks.length, 451);
    assert.equal(booked.total, 2500);
    const batch = await reservations.availabilityBatch({
      ...choice,
      trips: [added.id, 0, 1, 2],
    });
    assert.ok(batch.rows.length === 4 && batch.rows.every((r) => !r.available));
    await assert.rejects(write(4, tours), /INVALID/);
    await saveRevision(admin, "rollback", {
      version: 4,
      source: 2,
      reason: "Restore legacy view",
    });
    const after = await settings();
    assert.equal(after.tours[added.id].archived, true);
    assert.equal(after.tours[added.id].active, false);
    assert.equal((await reservations.quote(owner, choice)).status, "CLOSED");
    assert.equal(
      (await reservations.rows({ ref: booked.ref }))[0].tourName[0],
      "Hills",
    );
    await t.test(
      "master changes retain references and freeze pickup details in receipts",
      async () => {
        const point = {
          id: "gate",
          name: ["Gate", "ประตู"],
          point: [13.74, 100.51],
          extra: false,
          bangkok: true,
          active: true,
        };
        const set = (version, patch) =>
          saveRevision(admin, "publish", {
            version,
            patch,
            reason: "update master",
          });
        const { pickups, provinces } = after;
        assert.equal(pickups?.length, 3);
        await assert.rejects(set(5, { pickups: pickups.slice(1) }));
        await assert.rejects(set(5, { pickups: [...pickups, pickups[0]] }));
        await assert.rejects(
          set(5, {
            provinces: provinces.map((p) =>
              p.id === "bangkok" ? { ...p, active: false } : p,
            ),
          }),
        );
        await assert.rejects(
          set(5, { pickups: [...pickups, { ...point, extra: true }] }),
        );
        await set(5, {
          pickups: [...pickups, point],
          provinces: provinces.map((p) =>
            p.id === "bangkok" ? { ...p, name: ["BKK", "กรุงเทพมหานคร"] } : p,
          ),
        });
        assert.equal((await getPublicConfig()).tours[1].place[0], "BKK");
        const params = {
          ...choice,
          trip: 1,
          date: "2098-06-01",
          pickupId: "gate",
          slot: "last",
        };
        await assert.rejects(
          reservations.quote(owner, { ...params, extra: true }),
          { code: "INVALID" },
        );
        const q = await reservations.quote(owner, params);
        assert.equal(q.total, 1500);
        assert.equal(q.meetTime, "09:30");
        assert.equal(q.returnTime, "18:00");
        const stale = await reservations.quote(owner, {
          ...params,
          date: "2098-06-02",
        });
        const row = await reservations.book(
          owner,
          { ...contact, key: randomUUID(), quoteId: q.quoteId },
          "WEB",
        );
        await set(6, {
          pickups: [...pickups, { ...point, name: ["New gate", "ประตูใหม่"] }],
        });
        await assert.rejects(
          reservations.book(
            owner,
            { ...contact, key: randomUUID(), quoteId: stale.quoteId },
            "WEB",
          ),
          { code: "PRICE_CHANGED" },
        );
        const [saved] = await reservations.rows({ ref: row.ref });
        assert.deepEqual(saved.pickup, point.name);
        assert.deepEqual(saved.pickupPoint, point.point);
        const moved = await reservations.reschedule(
          {
            ref: row.ref,
            date: row.date,
            pickupId: "1",
            extra: false,
            key: randomUUID(),
          },
          "admin",
        );
        assert.equal(moved.pickupId, "1");
        assert.equal(moved.total, 1500);
        await saveRevision(admin, "rollback", {
          version: 7,
          source: 1,
          reason: "Restore master",
        });
        assert.equal((await settings()).pickups.at(-1).active, false);
        await assert.rejects(reservations.quote(owner, params), {
          code: "CLOSED",
        });
      },
    );
    await t.test(
      "minimum rental days reserve every day and enforce the selected plan",
      async () => {
        const pick = {
          ...choice,
          trip: 3,
          pickupId: "hotel",
          pickupAddress: "My Bangkok Hotel",
          date: "2098-07-01",
          days: 2,
        };
        for (const trip of [3, 6])
          await assert.rejects(
            reservations.quote(owner, { ...pick, trip, days: 1 }),
            { code: "MIN_DAYS" },
          );
        await assert.rejects(
          reservations.quote(owner, { ...pick, planId: "unknown" }),
          { code: "INVALID" },
        );
        const plan = after.tours[3].plans[0];
        const q = await reservations.quote(owner, { ...pick, planId: plan.id });
        assert.equal(q.total, 5400);
        const row = await reservations.book(
          owner,
          { ...contact, key: randomUUID(), quoteId: q.quoteId },
          "WEB",
        );
        assert.deepEqual(row.planName, plan.name);
        assert.equal(row.days, 2);
        assert.equal(row.returnAt.toISOString().slice(0, 10), "2098-07-02");
        assert.equal(
          (
            await reservations.quote(owner, {
              ...choice,
              trip: 1,
              date: "2098-07-02",
            })
          ).available,
          false,
        );
        assert.equal(
          (await reservations.quote(owner, { ...pick, date: "2098-06-30" }))
            .available,
          false,
        );
        assert.equal(
          (
            await reservations.quote(owner, {
              ...choice,
              trip: 1,
              date: "2098-07-03",
            })
          ).available,
          true,
        );
        await reservations.cancel(row.ref, "admin");
        assert.equal((await reservations.quote(owner, pick)).available, true);
      },
    );
    await t.test(
      "airport runs require an address and are charged once without discount",
      async () => {
        const pick = {
          ...choice,
          date: "2098-07-10",
          trip: 9,
          pickupId: "hotel",
        };
        await assert.rejects(reservations.quote(owner, pick), {
          code: "INVALID",
        });
        const q = await reservations.quote(owner, {
          ...pick,
          pickupAddress: "Siam Hotel",
        });
        assert.equal(q.total, 700);
        assert.equal(q.discountPercent, 0);
        assert.equal(q.pickup[0], "Siam Hotel");
      },
    );
    await db
      .collection("storageBudget")
      .updateOne(
        { _id: "tourImages" },
        { $set: { bytes: stats.imageLimitBytes - 128 } },
      );
    const outcomes = await Promise.all(
      ["a", "b"].map((s) => reserveImage(s.repeat(64), 128)),
    );
    assert.deepEqual(outcomes.sort(), [200, 507]);
    assert.equal((await storageStatus()).imageBytes, stats.imageLimitBytes);
    assert.equal((await upload(file)).status, 200);
    assert.equal(
      (await upload(readFileSync("public/ayutthaya.webp"))).status,
      507,
    );
    const command = db.command.bind(db);
    const mock = t.mock.method(db, "command", async (input) =>
      input.dbStats
        ? { dataSize: stats.limitBytes * 0.75, indexSize: stats.limitBytes / 8 }
        : command(input),
    );
    assert.equal(await reserveImage("e".repeat(64), 1), 507);
    mock.mock.mockImplementation(async () => {
      throw Error("stats unavailable");
    });
    assert.equal(await reserveImage("e".repeat(64), 1), 503);
    mock.mock.restore();
  },
);
