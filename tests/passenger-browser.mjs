import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
const root = process.env.TEST_ROOT || "http://127.0.0.1:3000";
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(root).hostname))
  throw Error("Use a local test server.");
const executablePath =
  process.env.CHROME_BIN ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find(existsSync);
const browser = await chromium.launch({ headless: true, executablePath });
const out = process.env.UI_SNAPSHOTS;
if (out) mkdirSync(out, { recursive: true });
try {
  const ctx = await browser.newContext({
    locale: "th-TH",
    timezoneId: "America/New_York",
    viewport: { width: 1440, height: 980 },
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      !msg.text().includes("Failed to load resource")
    )
      errors.push(msg.text());
  });
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.abort(),
  );
  await page.route("**/api/trips", (route) => {
    const action = route.request().postDataJSON().action;
    if (!["list", "availability", "availabilityBatch"].includes(action)) {
      errors.push("Unexpected operation " + action);
      return route.abort();
    }
    return route.continue();
  });
  const snapshot = async (name) => {
    const width = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      spills: [
        ...document.querySelectorAll(
          ".tt-content,.tt-bar,.tt-search,.tt-cards",
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    }));
    console.log(name, width);
    if (out)
      await page.screenshot({
        path: out + "/" + name + ".png",
        animations: "disabled",
      });
    assert.ok(width.document <= width.viewport);
    assert.equal(width.spills.length, 0);
  };
  await page.goto(root, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Find tours" }).waitFor();
  await page.locator(".tt-card .tt-photo").first().waitFor();
  const offsets = await page.locator(".tt-card").evaluateAll((cards) =>
    cards.map((card) => {
      const top = card.getBoundingClientRect().top;
      return card.querySelector(".tt-photo").getBoundingClientRect().top - top;
    }),
  );
  assert.ok(
    offsets.every((gap) => Math.abs(gap) < 1),
    "Covers must start at the top of every card",
  );
  // The catalogue can contain multiple screens of lazy-loaded tour covers.
  // Only images already visible in the initial viewport affect this snapshot.
  await page.waitForFunction(() =>
    [...document.images].every(
      (img) =>
        img.getBoundingClientRect().top >= window.innerHeight || img.complete,
    ),
  );
  await snapshot("home");
  await page.setViewportSize({ width: 360, height: 800 });
  await snapshot("phone");
  await page.locator(".tt-tools .tt-language").click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "ค้นหาทัวร์" }).waitFor();
  await snapshot("thai");
  await page.goto(root + "/en", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Find tours" }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .count(),
    0,
  );
  await page.getByRole("button", { name: "My trips" }).click();
  await page.getByText(/No bookings on this device/).waitFor();
  assert.equal(await page.locator(".tt-content details").count(), 1);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Destination" }).fill("Ayut");
  await page.getByRole("option", { name: "Ayutthaya" }).click();
  assert.equal(await page.locator(".tt-card").count(), 1);
  await page.locator(".tt-search .tt-date").click();
  await page.locator(".tt-calendar").waitFor();
  await snapshot("calendar");
  await page.locator(".tt-week button:not(:disabled)").first().click();
  await page.getByRole("button", { name: "View map" }).click();
  await page.locator(".tt-country").scrollIntoViewIfNeeded();
  await snapshot("country");
  await page.locator(".tt-card button").first().click();
  await page.locator(".tt-meet").waitFor();
  await snapshot("detail");
  await page.locator(".tt-map-switch [value=map]").click();
  await page.locator(".tt-route-map").scrollIntoViewIfNeeded();
  await page.locator(".tt-pin").first().waitFor();
  const markers = await page.locator(".tt-route-map").evaluate((el) => {
    const frame = el.getBoundingClientRect();
    return [...el.querySelectorAll(".tt-pin")].filter((pin) => {
      const box = pin.getBoundingClientRect();
      return (
        box.top >= frame.top &&
        box.bottom <= frame.bottom &&
        box.left >= frame.left &&
        box.right <= frame.right
      );
    }).length;
  });
  assert.equal(
    markers,
    await page.locator(".tt-schedule li").count(),
    "opening a previously hidden phone map fits every stop",
  );
  await snapshot("no-tiles");
  assert.equal(await page.locator(".tt-options [value=shared]").count(), 0);
  await page
    .getByRole("combobox", { name: "Pickup point" })
    .selectOption("hotel");
  await page.locator("#tt-hotel-address").fill("Bangkok hotel");
  await page.locator(".tt-total").scrollIntoViewIfNeeded();
  await snapshot("private");
  await page.locator(".tt-dialog-head .tt-language").click();
  await page
    .locator(".tt-total")
    .getByText(/ยอดสุทธิ/)
    .waitFor();
  await snapshot("private-th");
  assert.deepEqual(errors, []);
  // Hold the first list response to reproduce an immediate deep-link action on a new device.
  const direct = await browser.newPage({
    viewport: { width: 360, height: 800 },
  });
  let finish;
  const bootstrap = new Promise((resolve) => {
    finish = resolve;
  });
  let ready = false,
    lists = 0;
  const early = [];
  await direct.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "GET") return route.continue();
    const action = req.method() === "POST" ? req.postDataJSON()?.action : "";
    if (path === "/api/trips" && action === "list") {
      lists++;
      await bootstrap;
      ready = true;
      return route.fulfill({ json: { rows: [] } });
    }
    if (action === "availability")
      return route.fulfill({ json: { status: "OK", available: true } });
    if (action === "availabilityBatch")
      return route.fulfill({
        json: {
          rows: req
            .postDataJSON()
            .trips.map(() => ({ status: "OK", available: true })),
        },
      });
    if (!ready) early.push(path + " " + action);
    return route.fulfill({
      json:
        action === "quote"
          ? { error: "CLOSED" }
          : { items: [], refs: [], unread: false },
    });
  });
  await direct.goto(root + "/?panel=detail&trip=0&date=2097-05-13");
  await direct.getByRole("button", { name: "Check price" }).click();
  await direct.waitForTimeout(300);
  finish();
  await direct.locator(".tt-problem").waitFor();
  assert.equal(lists, 1);
  assert.deepEqual(early, []);
  await direct.goto(root + "/chat");
  await direct.locator("#tt-chat-title").waitFor();
  assert.equal(lists, 2, "the chat deep link obtains a guest session");
  await direct.getByRole("button", { name: "Close chat" }).click();
  await direct.locator(".tt-launch").click();
  await direct.getByRole("button", { name: "Close chat" }).click();
  await direct.waitForFunction(() =>
    document.activeElement?.classList.contains("tt-launch"),
  );
  console.log("Passenger browser checks passed.");
} finally {
  await browser.close();
}
