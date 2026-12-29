import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server.js";
import {
  initialEmail,
  emailSchema,
  readiness,
  deliveryStatus,
  sendResend,
} from "../app/server/email-provider.ts";

const env = {
  VERCEL_ENV: "production",
  RESEND_API_KEY: "mock-transport-key",
  TTB_EMAIL_FROM: "reservations@company.test",
};
const live = {
  ...initialEmail,
  deliveryMode: "LIVE",
  fromAddress: env.TTB_EMAIL_FROM,
  replyTo: "team@company.test",
};
const message = {
  id: "ref-1",
  subject: "การจอง",
  to: "test@example.invalid",
  text: "Booking details",
};

test("Email stays simulated unless production, approved sender and Resend key all match", async () => {
  assert.equal(initialEmail.deliveryMode, "SIMULATE");
  assert.equal(deliveryStatus(live, env), "LIVE");
  assert.ok(!JSON.stringify(readiness(env)).includes(env.RESEND_API_KEY));
  for (const update of [
    { apiKey: "forbidden" },
    { fromName: "Unsafe\nBcc: test@company.test" },
    { fromAddress: "malformed" },
    { maxRetries: 3 },
    { quotaAlertPercent: 0 },
  ])
    assert.equal(
      emailSchema.safeParse({ ...initialEmail, ...update }).success,
      false,
    );
  let calls = 0;
  for (const [config, runtime] of [
    [initialEmail, env],
    [{ ...live, deliveryMode: "OFF" }, env],
    [{ ...live, replyTo: "a@unapproved.test" }, env],
    [live, { ...env, VERCEL_ENV: "preview" }],
    [live, { ...env, RESEND_API_KEY: "" }],
    [live, { ...env, TTB_EMAIL_FROM: "other@company.test" }],
  ]) {
    assert.equal(
      (await sendResend(config, message, runtime, async () => calls++)).status,
      "BLOCKED",
    );
  }
  assert.equal(calls, 0);
});

test("Resend uses a stable idempotency key and returns only sanitized results", async () => {
  const sent = [];
  const send = () =>
    sendResend(live, message, env, async (url, init) => {
      sent.push({ url, init });
      return Response.json(
        { id: "fake-provider-id" },
        {
          headers: {
            "x-resend-daily-quota": "4",
            "x-resend-monthly-quota": "47",
          },
        },
      );
    });
  assert.deepEqual(await send(), { status: "ACCEPTED", daily: 4, monthly: 47 });
  await send();
  const { url, init } = sent[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(init.redirect, "error");
  assert.equal(
    init.headers["Idempotency-Key"],
    sent[1].init.headers["Idempotency-Key"],
  );
  assert.ok(init.headers["Idempotency-Key"].includes(message.id));
  assert.deepEqual(JSON.parse(init.body), {
    from: live.fromName + " <" + live.fromAddress + ">",
    reply_to: live.replyTo,
    to: [message.to],
    subject: message.subject,
    text: message.text,
  });
  for (const [http, name, expected] of [
    [429, "monthly_quota_exceeded", "QUOTA"],
    [429, "daily_quota_exceeded", "QUOTA"],
    [429, "rate_limit_exceeded", "TEMPORARY"],
    [500, "application_error", "TEMPORARY"],
    [403, "validation_error", "FAILED"],
  ]) {
    const outcome = await sendResend(live, message, env, async () =>
      Response.json(
        { name, message: env.RESEND_API_KEY },
        { status: http, headers: { "retry-after": "90" } },
      ),
    );
    assert.equal(outcome.status, expected);
    if (expected === "TEMPORARY") assert.equal(outcome.retryAfter, 90);
    assert.ok(!JSON.stringify(outcome).includes(env.RESEND_API_KEY));
  }
  const timeout = await sendResend(live, message, env, async () => {
    throw Error("ambiguous result");
  });
  assert.deepEqual(timeout, { status: "TIMEOUT" });
});

test(
  "Email admin API checks role, revision, environment and live approval",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname));
    const name = "test_email_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    process.env.VERCEL_ENV = "development";
    process.env.RESEND_API_KEY = env.RESEND_API_KEY;
    process.env.TTB_EMAIL_FROM = env.TTB_EMAIL_FROM;
    const { db, client } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { POST } = await import("../app/api/admin/email/route.ts");
    const { digest, staffToken } = await import("../app/server/auth.ts");
    const credentialVersion = randomUUID();
    await db.collection("access").insertOne({
      _id: "admin",
      role: "admin",
      enabled: true,
      credentialVersion,
    });
    async function session(id) {
      const token = randomUUID();
      await db.collection("staffSessions").insertOne({
        _id: digest(token),
        id,
        credentialVersion,
        expiresAt: new Date(Date.now() + 60000),
      });
      return "ttbStaff=" + (await staffToken(token));
    }
    const post = (cookie, body) =>
      POST(
        new NextRequest("http://localhost/api/admin/email", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify(body),
        }),
      );
    const admin = await session("admin");
    assert.equal((await post("", { action: "get" })).status, 401);
    assert.equal(
      (await post(await session("staff"), { action: "get" })).status,
      403,
    );
    const initial = await (
      await post(admin, { action: "get", lang: 1 })
    ).json();
    assert.equal(initial.status, "SIMULATE");
    assert.equal(initial.setup.ready, false);
    assert.ok(initial.preview.subject.length > 0);
    assert.ok(!JSON.stringify(initial).includes(env.RESEND_API_KEY));
    const save = {
      action: "save",
      environment: "UAT",
      version: 0,
      reason: "test configuration",
      confirmLive: false,
      value: { ...initial.value, fromName: "Test operator" },
    };
    assert.equal(
      (await post(admin, { ...save, value: live, confirmLive: true })).status,
      403,
    );
    assert.equal(
      (await post(admin, { ...save, environment: "Production" })).status,
      400,
    );
    assert.equal(
      (await post(admin, { ...save, value: { ...save.value, key: "invalid" } }))
        .status,
      400,
    );
    assert.equal((await post(admin, save)).status, 200);
    assert.equal((await post(admin, save)).status, 409);
    assert.equal(
      (await (await post(admin, { action: "get" })).json()).value.fromName,
      "Test operator",
    );
    assert.equal(
      await db.collection("auditLogs").countDocuments({ action: "email" }),
      1,
    );
    await t.test(
      "Worker scopes jobs, skips historical events, and claims each live job once",
      async (t) => {
        const requests = [];
        t.mock.method(globalThis, "fetch", async (url, init) => {
          requests.push({ url, init });
          return Response.json(
            { id: "mock-id" },
            { headers: { "x-resend-daily-quota": "82" } },
          );
        });
        const { reservations } = await import("../app/server/booking.ts");
        const { processNotifications } =
          await import("../app/server/notifications.ts");
        const book = async (date) => {
          const owner = randomUUID();
          const quote = await reservations.quote(owner, {
            trip: 0,
            date,
            count: 1,
            extra: false,
          });
          const row = await reservations.book(
            owner,
            {
              quoteId: quote.quoteId,
              key: randomUUID(),
              name: "Example",
              email: "person@example.invalid",
              locale: 0,
              accepted: true,
            },
            "WEB",
          );
          return row.ref;
        };
        const prior = await book("2098-07-10");
        // Stub the deployment only after the test DB is bound to loopback
        // and fetch is under test control. No messages leave this process.
        process.env.VERCEL_ENV = "production";
        t.after(() => {
          process.env.VERCEL_ENV = "development";
        });
        const publish = { ...save, version: 1, value: live };
        assert.equal((await post(admin, publish)).status, 403);
        assert.equal(
          (await post(admin, { ...publish, confirmLive: true })).status,
          200,
        );
        const fresh = await book("2098-07-11");
        await Promise.all([
          processNotifications(new Date(), fresh),
          processNotifications(new Date(), fresh),
        ]);
        assert.equal(requests.length, 1);
        const jobs = db.collection("deliveries");
        assert.equal(await jobs.countDocuments({ ref: prior }), 0);
        await processNotifications();
        assert.equal(
          (await jobs.findOne({ ref: prior, channel: "EMAIL" })).status,
          "SKIPPED",
        );
        assert.equal(
          (await jobs.findOne({ ref: fresh, channel: "EMAIL" })).status,
          "ACCEPTED",
        );
        assert.equal(requests.length, 1);
        assert.equal(
          (await (await post(admin, { action: "get" })).json()).quotas[0].used,
          82,
        );
        const { guestToken } = await import("../app/server/auth.ts");
        const { POST: notify } =
          await import("../app/api/notifications/route.ts");
        const cookie = "tourGuest=" + (await guestToken(randomUUID()));
        const requestCode = () =>
          notify(
            new NextRequest("http://localhost/api/notifications", {
              method: "POST",
              headers: { "content-type": "application/json", cookie },
              body: JSON.stringify({
                action: "request",
                mode: "recover",
                email: "person@example.invalid",
                ref: fresh,
              }),
            }),
          );
        assert.equal((await requestCode()).status, 200);
        assert.equal(requests.length, 2);
        assert.match(JSON.parse(requests[1].init.body).text, /\b\d{6}\b/);
        assert.equal(
          await db.collection("verificationMailbox").countDocuments(),
          0,
        );
        const off = {
          ...save,
          version: 2,
          value: { ...live, deliveryMode: "OFF" },
        };
        assert.equal((await post(admin, off)).status, 200);
        assert.equal((await requestCode()).status, 503);
        const paused = await book("2098-07-12");
        await processNotifications();
        assert.equal(
          (await jobs.findOne({ ref: paused, channel: "EMAIL" })).status,
          "OFF",
        );
        assert.equal(requests.length, 2);
      },
    );
  },
);
