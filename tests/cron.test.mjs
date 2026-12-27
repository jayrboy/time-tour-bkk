import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const localUri = process.env.CRON_TEST_URI || process.env.PLATFORM_TEST_URI;
const isolated = new URL(localUri || "mongodb://127.0.0.1:27017");
if (
  isolated.protocol !== "mongodb:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(isolated.hostname)
)
  throw Error("Use a local MongoDB test instance for the cron test");
const database = "test_cron_" + randomUUID().replaceAll("-", "");
isolated.pathname = "/" + database;
process.env.MONGODB_URI = isolated.href;

test("Vercel skips background intervals and a local Node server still schedules one", async (t) => {
  const { register } = await import("../instrumentation.ts");
  t.after(() => {
    clearInterval(globalThis.ttbWorker);
    delete globalThis.ttbWorker;
  });
  process.env.NEXT_RUNTIME = "nodejs";
  delete process.env.TTB_DISABLE_WORKER;
  delete process.env.NEXT_PHASE;
  process.env.VERCEL = "1";
  delete process.env.VERCEL_ENV;
  await register();
  assert.ok(!globalThis.ttbWorker);
  delete process.env.VERCEL;
  process.env.VERCEL_ENV = "preview";
  await register();
  assert.ok(!globalThis.ttbWorker);
  delete process.env.VERCEL_ENV;
  process.env.TTB_DISABLE_WORKER = "1";
  await register();
  assert.ok(!globalThis.ttbWorker);
  delete process.env.TTB_DISABLE_WORKER;
  await register();
  assert.ok(globalThis.ttbWorker);
  assert.equal(globalThis.ttbWorker.hasRef(), false);
});

async function cron(authorization, method = "GET") {
  const { GET } = await import("../app/api/cron/notifications/route.ts");
  const response = await GET(
    new Request("http://localhost/api/cron/notifications", {
      method,
      headers: authorization ? { authorization } : {},
    }),
  );
  assert.match(response.headers.get("cache-control"), /no-store/);
  return response;
}

test("cron requires a configured secret and exact bearer authorization", async () => {
  delete process.env.CRON_SECRET;
  assert.equal((await cron("Bearer undefined")).status, 503);
  process.env.CRON_SECRET = "  ";
  assert.equal((await cron()).status, 503);
  const secret = randomUUID();
  process.env.CRON_SECRET = secret;
  assert.equal((await cron("Bearer " + secret, "HEAD")).status, 405);
  for (const header of [
    undefined,
    secret,
    "Basic " + secret,
    "Bearer x",
    "Bearer " + randomUUID(),
  ]) {
    const response = await cron(header);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { ok: false });
  }
});

test(
  "authorized calls process each notice once and keep worker failures private",
  { skip: !localUri },
  async (t) => {
    process.env.CRON_SECRET = randomUUID();
    const header = "Bearer " + process.env.CRON_SECRET;
    const { db, client } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, database);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { reservations } = await import("../app/server/booking.ts");
    const owner = randomUUID();
    const quote = await reservations.quote(owner, {
      trip: 0,
      count: 2,
      extra: false,
      date: "2097-09-12",
    });
    const row = await reservations.book(
      owner,
      {
        quoteId: quote.quoteId,
        email: "cron@example.invalid",
        name: "Example",
        key: randomUUID(),
        locale: 1,
        accepted: true,
      },
      "WEB",
    );
    const jobs = db.collection("uatDeliveries");
    assert.equal((await cron()).status, 401);
    assert.equal(await jobs.countDocuments({ ref: row.ref }), 0);
    for (const response of await Promise.all([cron(header), cron(header)])) {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true });
    }
    const notices = await jobs.find({ ref: row.ref }).toArray();
    assert.deepEqual(notices.map((n) => n.channel).sort(), ["EMAIL", "IN_APP"]);
    t.mock.method(reservations, "rows", async () => {
      throw Error("private connection details");
    });
    const failed = await cron(header);
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { ok: false });
  },
);
