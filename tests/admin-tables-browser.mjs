import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const root = new URL(process.env.TEST_ROOT || "http://127.0.0.1:3000");
if (!["127.0.0.1", "localhost", "[::1]"].includes(root.hostname))
  throw Error("Use a local test server.");
const executablePath =
  process.env.CHROME_BIN ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find(existsSync);
const out = process.env.UI_SNAPSHOTS;
if (out) mkdirSync(out, { recursive: true });

const createdAt = "2026-03-18T06:30:00Z";
const headline = ["New meeting point", "แจ้งจุดนัดพบใหม่"];
const delivery = {
  _id: "TTB-1234567890123:1:BOOKING_CONFIRMED:EMAIL:",
  ref: "TTB-1234567890123",
  event: "BOOKING_CONFIRMED",
  locale: "en-GB",
  version: 2,
  masked: "g***@***",
  heading: "Booking confirmed",
  body: "Your driver will meet you in the lobby at 08:30.",
  status: "SIMULATED",
  at: createdAt,
  attempts: 1,
};
const mib = 1024 ** 2;
const responses = {
  session: {
    user: { id: "admin", role: "admin" },
    canEdit: ["pricing"],
    environment: "UAT",
  },
  notices: { items: [] },
  deliveries: {
    pending: [{ ref: "TTB-9876543210987", at: "2030-04-01T00:00:00Z" }],
    list: [delivery],
    emailStatus: "SIMULATE",
  },
  history: {
    rows: [
      {
        _id: 3,
        actor: "pricing-admin",
        reason: "Update charter fare",
        changes: ["pricing"],
        createdAt,
      },
      {
        _id: 2,
        actor: "tour-editor",
        reason: "Restore Bangkok pickup",
        changes: ["pickups"],
        createdAt,
      },
    ],
    logs: [
      { actor: "mail-admin", action: "email", target: "email-v1", createdAt },
    ],
  },
  news: {
    items: [
      {
        _id: "432a249b-fd4f-405d-8ba7-728d23752df8",
        headline,
        body: ["Meet the driver by the hotel lobby.", "นัดพบคนขับที่ล็อบบี้โรงแรม"],
        pinned: true,
        enabled: true,
        startsAt: createdAt,
        expiresAt: null,
        roles: ["admin", "staff"],
      },
    ],
  },
  storage: {
    database: "test_admin_tables",
    dataBytes: 8 * mib,
    indexBytes: mib,
    limitBytes: 512 * mib,
    imageBytes: 0,
    reviewBytes: 0,
    reviewLimitBytes: 16 * mib,
    imageLimitBytes: 64 * mib,
    minPoolSize: 0,
    maxPoolSize: 3,
    maxConnecting: 1,
    waitQueueTimeoutMS: 5000,
    maxIdleTimeMS: 30000,
  },
};

const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const [lang, width] of [
    ["en", 1366],
    ["th", 360],
  ]) {
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width, height: 800 },
    });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== root.origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/admin" && req.method() === "POST") {
        const { action } = req.postDataJSON();
        if (Object.hasOwn(responses, action))
          return route.fulfill({ json: responses[action] });
        errors.push("Unexpected admin action " + action);
      } else errors.push("Unexpected API " + url.pathname);
      return route.abort();
    });
    const visit = async (area) => {
      const url = new URL("/admin", root);
      url.searchParams.set("area", area);
      url.searchParams.set("lang", lang);
      await page.goto(url.href);
    };
    const row = (hasText) =>
      page.getByRole("table").getByRole("row").filter({ hasText });
    const checkLayout = async (area) => {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        (await page.getByRole("columnheader").count()) >= 2,
        area + " needs table headings",
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `${area} exceeds ${width}px in ${lang}`,
      );
      if (out)
        await page.screenshot({
          path: `${out}/tables-${area}-${lang}.png`,
          fullPage: true,
          animations: "disabled",
        });
    };
    const logTools = page.getByRole("button", {
      name: /Back up and clear logs|สำรองและล้างประวัติ/,
    });

    await visit("notifications/deliveries");
    await row(responses.deliveries.pending[0].ref).waitFor();
    const sent = row(delivery.ref);
    await sent.waitFor();
    assert.match(
      await sent.innerText(),
      lang === "th" ? /ยืนยันการจอง/ : /Booking confirmed/,
    );
    await logTools.waitFor();
    await checkLayout("deliveries");
    await sent.getByRole("button", { name: /View message|ดูข้อความ/ }).click();
    await page.getByText(delivery.body, { exact: true }).waitFor();

    await visit("developer/history");
    const current = row("pricing-admin");
    const previous = row("tour-editor");
    await current.waitFor();
    await previous.waitFor();
    await row("mail-admin").waitFor();
    const search = page.getByLabel(/Search revisions|ค้นหารุ่น/);
    const reason = page.getByLabel(/Rollback reason|เหตุผลที่ย้อนรุ่น/);
    const restore = previous.getByRole("button", { name: /Restore|ย้อน/ });
    assert.equal(await search.evaluate((el) => el.required), false);
    assert.equal(await reason.evaluate((el) => el.required), true);
    assert.ok(await restore.isDisabled());
    assert.equal(
      await current.getByRole("button", { name: /Restore|ย้อน/ }).count(),
      0,
    );
    await checkLayout("history");
    await reason.fill("x");
    await search.fill("tour-editor");
    await current.waitFor({ state: "hidden" });
    await previous.waitFor();
    assert.equal(await reason.inputValue(), "x");
    assert.ok(await restore.isDisabled());
    await reason.fill("Review original pickup");
    assert.ok(await restore.isEnabled());
    await search.clear();
    await current.waitFor();
    assert.equal(await reason.inputValue(), "Review original pickup");

    await visit("announcements");
    const bulletin = row(headline[lang === "th" ? 1 : 0]);
    await bulletin.waitFor();
    assert.ok(
      await bulletin
        .getByRole("button", { name: /Withdraw|ยกเลิกข่าว/ })
        .isEnabled(),
    );
    await checkLayout("announcements");

    await visit("storage");
    await logTools.waitFor();
    const poolSize = row("maxPoolSize");
    await poolSize.waitFor();
    assert.match(await poolSize.innerText(), /\b3\b/);
    await row("maxIdleTimeMS").waitFor();
    await checkLayout("storage");
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "Admin tables, email details, revision search and rollback guards passed in English and Thai.",
  );
} finally {
  await browser.close();
}
