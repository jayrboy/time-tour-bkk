import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server.js";
test(
  "UAT configuration, notices, QR, recovery and concurrent delivery",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    const name = "test_platform_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
    const { db, client } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { POST: admin } = await import("../app/api/admin/route.ts");
    const { POST: trips } = await import("../app/api/trips/route.ts");
    const { POST: inbox } = await import("../app/api/notifications/route.ts");
    const { GET: qr } = await import("../app/q/[code]/route.ts");
    const { processNotifications } =
      await import("../app/server/notifications.ts");
    const { settings, defaults } = await import("../app/server/settings.ts");
    const post = (handler, cookie, action, values = {}) =>
      handler(
        new NextRequest("http://localhost/api/test", {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ action, ...values }),
        }),
      );
    const { seedAdmin } = await import("../app/server/admin-credentials.ts");
    const adminPassword = randomUUID();
    await seedAdmin(db, adminPassword);
    async function signIn(id) {
      const password = id === "admin" ? adminPassword : randomUUID();
      if (id !== "admin")
        process.env["TTB_" + id.toUpperCase() + "_PASSWORD"] = password;
      const r = await post(admin, "", "login", { id, password });
      assert.equal(r.status, 200);
      return r.headers.get("set-cookie").split(";")[0];
    }
    const [a, d, v, staff, staff2] = await Promise.all(
      ["admin", "developer", "viewer", "staff", "staff2"].map(signIn),
    );
    const draft = { version: 1, reason: "UAT test", patch: { chat: false } };
    for (const user of [a, v, staff])
      assert.equal((await post(admin, user, "publish", draft)).status, 403);
    assert.equal(
      (await post(admin, d, "publish", { ...draft, environment: "Production" }))
        .status,
      403,
    );
    assert.equal((await post(admin, d, "draft", draft)).status, 200);
    assert.equal((await settings()).chat, true);
    assert.equal((await post(admin, d, "publish", draft)).status, 200);
    assert.equal((await settings()).chat, false);
    assert.equal((await post(admin, d, "publish", draft)).status, 409);
    assert.equal(
      (
        await post(admin, d, "rollback", {
          version: 2,
          source: 1,
          reason: "restore",
        })
      ).status,
      200,
    );
    assert.equal((await settings()).chat, true);
    const invalid = structuredClone(defaults.templates);
    invalid[0].body = "{{bad}}";
    for (const patch of [
      { templates: invalid },
      { baseFare: 1e-10 },
      { discount: 100.01 },
      { discount: 10.001 },
      { discount: "15" },
    ])
      assert.equal(
        (await post(admin, a, "publish", { ...draft, version: 3, patch }))
          .status,
        400,
      );
    const restricted = await post(admin, d, "deliveries");
    assert.equal(restricted.status, 403);
    assert.equal(
      JSON.stringify(await (await post(admin, a, "config")).json()).includes(
        adminPassword,
      ),
      false,
    );
    const scan = () =>
      qr(
        new NextRequest("http://localhost/q/demo?url=https://example.invalid"),
        { params: Promise.resolve({ code: "demo" }) },
      );
    const sign = {
      code: "demo",
      enabled: true,
      label: ["Trip", "ทริป"],
      trip: 0,
      destination: "TOUR_DETAIL",
      location: "UAT",
      startsAt: "",
      expiresAt: "",
    };
    for (const trip of [0, 1]) {
      assert.equal(
        (await post(admin, a, "sign", { value: { ...sign, trip } })).status,
        200,
      );
      assert.equal(
        (await scan()).headers.get("location"),
        "/?panel=detail&trip=" + trip,
      );
    }
    await post(admin, a, "sign", { value: { ...sign, enabled: false } });
    assert.equal((await scan()).status, 410);
    const note = {
      roles: ["staff"],
      headline: ["Team", "ทีม"],
      body: ["Hello", "สวัสดี"],
      startsAt: new Date().toISOString(),
      expiresAt: "",
      pinned: true,
    };
    assert.equal(
      (await post(admin, a, "announce", { value: note })).status,
      200,
    );
    const notices = async (cookie) =>
      (await (await post(admin, cookie, "notices")).json()).items;
    assert.equal((await notices(d)).length, 0);
    const [item] = await notices(staff);
    await post(admin, staff, "read", { id: item.id });
    assert.equal((await notices(staff))[0].read, true);
    assert.equal((await notices(staff2))[0].read, false);
    const start = async () =>
      (await post(trips, "", "list")).headers.get("set-cookie").split(";")[0];
    const owner = await start(),
      guest = await start();
    const date = "2097-09-12";
    const quote = await (
      await post(trips, owner, "quote", {
        trip: 0,
        count: 3,
        extra: false,
        pickupId: "1",
        date,
      })
    ).json();
    assert.equal(quote.total, 2700);
    const email = "test@example.invalid";
    const booking = await (
      await post(trips, owner, "book", {
        quoteId: quote.quoteId,
        email,
        name: "Example",
        key: randomUUID(),
        locale: 1,
        accepted: true,
      })
    ).json();
    assert.ok(booking.ref);
    const { ref } = booking;
    const immediate = await (await post(inbox, owner, "list")).json();
    assert.equal(
      immediate.items.length,
      1,
      "Web confirmation is visible immediately",
    );
    assert.equal(immediate.items[0].ref, ref);
    assert.match(immediate.items[0].body, /07:30/);
    assert.deepEqual(
      (await (await post(inbox, guest, "list")).json()).items,
      [],
    );
    const jobs = db.collection("deliveries");
    await Promise.all([processNotifications(), processNotifications()]);
    assert.equal(await jobs.countDocuments({ ref }), 2);
    const reminder = new Date(date + "T06:30:00+07:00");
    await Promise.all([
      processNotifications(reminder),
      processNotifications(reminder),
    ]);
    assert.equal(await jobs.countDocuments({ ref }), 4);
    const mail = await jobs.findOne({ channel: "EMAIL", event: "TRIP_DAY" });
    assert.equal(mail.locale, "th-TH");
    assert.match(mail.body, /UTC\+7/);
    assert.equal(
      (await (await post(inbox, guest, "list")).json()).items.length,
      0,
    );
    const request = { ref, email, mode: "recover" };
    assert.equal((await post(inbox, guest, "request", request)).status, 200);
    const challenge = await db
      .collection("verificationMailbox")
      .findOne({ ref });
    const code = challenge.body.match(/\d{6}/)[0];
    const verify = () => post(inbox, guest, "verify", { ...request, code });
    assert.deepEqual(
      (await Promise.all([verify(), verify()])).map((r) => r.status).sort(),
      [200, 403],
    );
    assert.equal(
      (await (await post(inbox, guest, "list")).json()).items.length,
      2,
    );
    assert.equal((await post(trips, guest, "lookup", { ref })).status, 200);
    const payload = { ref, mode: "change", email: "new@example.invalid" };
    await post(inbox, guest, "request", payload);
    const changed = await db
      .collection("verificationMailbox")
      .findOne({ to: payload.email });
    assert.equal(
      (
        await post(inbox, guest, "verify", {
          ...payload,
          code: changed.body.match(/\d{6}/)[0],
        })
      ).status,
      200,
    );
    await post(admin, a, "logout");
    assert.equal((await post(admin, a, "session")).status, 401);
    assert.equal(
      (await db.collection("reservations").findOne({ ref })).email,
      payload.email,
    );
    const codeRequest = { ref, email: payload.email, mode: "recover" };
    await post(inbox, owner, "request", codeRequest);
    await db
      .collection("codes")
      .updateMany({}, { $set: { expiresAt: new Date(0) } });
    assert.equal(
      (await post(inbox, owner, "verify", { ...codeRequest, code: "123456" }))
        .status,
      403,
    );
    for (const [i, simulation] of [
      "TIMEOUT",
      "QUOTA",
      "BOUNCE",
      "TEMPORARY",
    ].entries()) {
      const version = (await settings()).version;
      const change = await post(admin, d, "publish", {
        reason: "simulate provider",
        version,
        patch: { simulation },
      });
      assert.equal(change.status, 200);
      const date = "2097-10-0" + (i + 1);
      const quote = await (
        await post(trips, owner, "quote", {
          trip: 1,
          count: 2,
          extra: false,
          date,
        })
      ).json();
      const { ref } = await (
        await post(trips, owner, "book", {
          quoteId: quote.quoteId,
          email: i + "@example.invalid",
          name: "Visitor",
          key: randomUUID(),
          locale: 0,
          accepted: true,
        })
      ).json();
      assert.ok(ref);
      const now = new Date();
      await processNotifications(now);
      await Promise.all([
        processNotifications(new Date(+now + 61000)),
        processNotifications(new Date(+now + 61000)),
      ]);
      await processNotifications(new Date(+now + 242000));
      const emailJob = await jobs.findOne({ ref, channel: "EMAIL" });
      assert.equal(
        emailJob.status,
        simulation === "TEMPORARY" ? "FAILED" : simulation,
      );
      assert.equal(emailJob.attempts, simulation === "TEMPORARY" ? 3 : 1);
      assert.equal(await jobs.countDocuments({ ref, channel: "IN_APP" }), 1);
    }
  },
);
