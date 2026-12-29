import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

test(
  "reviews require a completed guest booking, strip photo metadata, cap storage and publish public fields only",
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
    ]);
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
  },
);
