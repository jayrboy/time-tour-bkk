import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

test(
  "verified and email reviews protect private fields, deduplicate and share photo limits",
  { skip: !process.env.REVIEW_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.REVIEW_TEST_URI);
    const name = "test_reviews_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    const { NextRequest } = await import("next/server.js");
    const { db, client } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { GET, POST } = await import("../app/api/reviews/route.ts");
    const { GET: image } = await import("../app/api/reviews/[id]/route.ts");
    const { guestToken } = await import("../app/server/auth.ts");
    const owner = randomUUID(),
      other = randomUUID();
    const guest = "tourGuest=" + (await guestToken(owner));
    const stranger = "tourGuest=" + (await guestToken(other));
    const url = "http://localhost/api/reviews";
    const get = () => GET(new NextRequest(url)).then((r) => r.json());
    const post = (cookie, body, headers = {}) =>
      POST(
        new NextRequest(url, {
          method: "POST",
          headers: { cookie, "X-TTB-Review": "1", ...headers },
          body,
        }),
      );
    const refs = ["TTB-TRIP01", "TTB-TRIP02", "TTB-TRIP03", "TTB-TRIP04"];
    await db.collection("reservations").insertMany(
      refs.map((ref, i) => ({
        kind: "booking",
        ref,
        owner,
        name: "Private Guest",
        email: "guest@example.com",
        phone: "0123456789",
        trip: i,
        key: randomUUID(),
        quoteId: randomUUID(),
        status: i === 1 ? "CANCELLED" : "CONFIRMED",
        price: {
          base: 1000,
          pickup: 0,
          subtotal: 1000,
          bps: 0,
          discount: 0,
          total: 1000,
        },
        returnAt: new Date(Date.now() + (i === 2 ? 86400000 : -86400000)),
      })),
    );
    const eligible = async (cookie) =>
      (
        await post(cookie, JSON.stringify(refs), {
          "Content-Type": "application/json",
        })
      ).json();
    assert.deepEqual(await eligible(guest), { eligible: [0, 3] });
    assert.deepEqual(await eligible(stranger), { eligible: [] });
    assert.equal((await get()).total, 0);
    const form = (extra = {}) => {
      const body = new FormData();
      for (const [key, value] of Object.entries({
        ref: refs[0],
        stars: "5",
        comment: "Great trip!",
        consent: "true",
        ...extra,
      }))
        body.set(key, value);
      return body;
    };
    assert.equal((await post("", form())).status, 401);
    assert.equal((await post(stranger, form())).status, 403);
    assert.equal(
      (await post(guest, form(), { "sec-fetch-site": "cross-site" })).status,
      403,
    );
    for (const ref of refs.slice(1, 3))
      assert.equal((await post(guest, form({ ref }))).status, 403);
    for (const extra of [
      { stars: "0" },
      { stars: "6" },
      { comment: " " },
      { consent: "false" },
      { comment: "contact me at test@example.com" },
      { comment: refs[2] },
    ])
      assert.equal((await post(guest, form(extra))).status, 400);
    const fake = new File(["not an image"], "spoof.jpg", {
      type: "image/jpeg",
    });
    assert.equal((await post(guest, form({ photo: fake }))).status, 400);
    const bytes = await sharp({
      create: { width: 1400, height: 700, channels: 3, background: "green" },
    })
      .withExif({ IFD0: { Artist: "Private Guest" } })
      .jpeg()
      .toBuffer();
    const photo = new File([bytes], "private.jpg", { type: "image/jpeg" });
    const race = await Promise.all([
      post(guest, form({ photo })),
      post(guest, form({ photo })),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
    assert.deepEqual(await eligible(guest), { eligible: [3] });
    const feed = await get();
    assert.equal(feed.average, 5);
    assert.equal(feed.total, 1);
    const [item] = feed.items;
    assert.deepEqual(Object.keys(item).sort(), [
      "comment",
      "createdAt",
      "hasPhoto",
      "id",
      "stars",
      "trip",
      "verified",
    ]);
    assert.equal(item.verified, true);
    assert.equal(item.hasPhoto, true);
    assert.equal(item.comment, "Great trip!");
    const read = (id) =>
      image(new Request(url), { params: Promise.resolve({ id }) });
    assert.equal((await read(refs[0])).status, 404);
    const result = await read(item.id);
    assert.equal(result.headers.get("content-type"), "image/webp");
    const data = Buffer.from(await result.arrayBuffer());
    const metadata = await sharp(data).metadata();
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.width, 960);
    const budget = db.collection("storageBudget");
    const saved = await budget.findOne({ _id: "reviewPhotos" });
    assert.equal(saved.count, 1);
    assert.equal(saved.bytes, data.length);
    const { storageStatus } = await import("../app/server/storage.ts");
    const status = await storageStatus();
    assert.equal(status.reviewBytes, data.length);
    assert.equal(status.reviewLimitBytes, 16 * 1024 * 1024);
    await budget.updateOne(
      { _id: "reviewPhotos" },
      { $set: { bytes: 16 * 1024 * 1024 } },
    );
    const limits = db.collection("limits");
    await limits.deleteMany({});
    assert.equal(
      (await post(guest, form({ ref: refs[3], photo }))).status,
      507,
    );
    assert.equal(
      (await post(guest, form({ ref: refs[3], stars: "3" }))).status,
      201,
    );
    assert.equal((await get()).average, 4);
    // Legacy records predate the verified flag and always had a completed trip.
    await db
      .collection("reviews")
      .updateOne({ id: item.id }, { $unset: { verified: "" } });
    assert.equal(
      (await get()).items.find((r) => r.id === item.id).verified,
      true,
    );

    const email = "visitor@example.com";
    const publicForm = (extra = {}) => {
      const body = form({ email, trip: "0" });
      body.delete("ref");
      for (const [key, value] of Object.entries(extra)) body.set(key, value);
      return body;
    };
    assert.equal((await eligible("")).error, "INELIGIBLE");
    assert.equal((await post("", publicForm({ photo }))).status, 507);
    const oversized = new File([new Uint8Array(4 * 1024 * 1024)], "huge.jpg");
    assert.equal(
      (await post("", publicForm({ photo: oversized }))).status,
      413,
    );
    await budget.updateOne(
      { _id: "reviewPhotos" },
      { $set: { bytes: saved.bytes } },
    );
    for (const invalid of [
      { email: "invalid" },
      { trip: "" },
      { trip: "10000" },
      { stars: "6" },
      { consent: "false" },
      { comment: email },
      { verified: "true" },
      { ref: refs[0] },
      { photo: fake },
    ])
      assert.equal((await post("", publicForm(invalid))).status, 400);
    const repeatedField = publicForm();
    repeatedField.append("email", "another@example.com");
    assert.equal((await post("", repeatedField)).status, 400);
    // Allow the rate-limit window to roll over once during this test.
    let requestStatus;
    for (let i = 0; i < 13 && requestStatus !== 429; i++)
      requestStatus = (await post("", publicForm({ stars: "0" }))).status;
    assert.equal(requestStatus, 429);
    await limits.deleteMany({});
    const attempts = await Promise.all([
      post("", publicForm({ email: " VISITOR@EXAMPLE.COM ", photo })),
      post(stranger, publicForm({ photo })),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await post(guest, publicForm())).status, 409);
    assert.equal((await post("", publicForm({ trip: "1" }))).status, 201);
    const publicFeed = await get();
    assert.equal(publicFeed.total, 4);
    const publicItems = publicFeed.items.filter((r) => !r.verified);
    assert.equal(publicItems.length, 2);
    const withPhoto = publicItems.find((r) => r.hasPhoto);
    assert.equal(withPhoto.trip, 0);
    assert.equal((await read(withPhoto.id)).status, 200);
    assert.deepEqual(Object.keys(withPhoto).sort(), Object.keys(item).sort());
    assert.equal((await budget.findOne({ _id: "reviewPhotos" })).count, 2);
    const stored = await db
      .collection("reviews")
      .find({ verified: false })
      .toArray();
    assert.notEqual(stored[0]._id, stored[1]._id);
    const logs = await db
      .collection("auditLogs")
      .find({ action: "review.publish" })
      .toArray();
    assert.equal(logs.length, 4);
    assert.ok(
      logs.some((log) => log.target === withPhoto.id && log.actor === "guest"),
    );
    assert.doesNotMatch(
      JSON.stringify([publicFeed, stored, logs]),
      /visitor@example\.com/i,
    );
    assert.equal(JSON.stringify(publicFeed).includes(stored[0]._id), false);
    const { defaults } = await import("../app/server/settings.ts");
    const values = structuredClone(defaults);
    values.tours[0].active = false;
    values.tours[1].archived = true;
    await db.collection("configVersions").insertOne({ _id: 2, values });
    for (const trip of ["0", "1"]) {
      const denied = await post(
        "",
        publicForm({ trip, email: "later@example.com" }),
      );
      assert.equal(denied.status, 400);
      assert.equal((await denied.json()).error, "UNAVAILABLE");
    }
  },
);
