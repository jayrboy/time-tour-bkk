import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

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
const browser = await chromium.launch({ headless: true, executablePath });
const photo = readFileSync(new URL("../public/bangkok.jpg", import.meta.url));
const booking = {
  ref: "TTB-LOCAL001",
  date: "2025-04-10",
  status: "CONFIRMED",
  trip: 0,
  tourName: ["A visit to Ayutthaya", "ทริปอยุธยา"],
};
const comment = "Great day out with the family";
const path = "/api/reviews";
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(12000);
  let submissions = 0;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== root.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/public")
      return route.fulfill({ json: { offline: true } });
    if (url.pathname === "/api/trips") {
      const payload = req.postDataJSON();
      if (payload.action === "list")
        return route.fulfill({ json: { rows: [booking] } });
      const free = { available: true, status: "OK", date: payload.date };
      return route.fulfill({
        json: payload.trips ? { rows: payload.trips.map(() => free) } : free,
      });
    }
    if (url.pathname === path + "/sample")
      return route.fulfill({ contentType: "image/jpeg", body: photo });
    if (url.pathname === "/api/notifications")
      return route.fulfill({ json: { items: [], refs: [booking.ref] } });
    if (url.pathname !== path)
      return route.fulfill({
        json: { items: [], refs: [], unread: false, chat: false },
      });
    if (req.method() === "GET") {
      return route.fulfill({
        json: {
          items: submissions
            ? [
                {
                  id: "sample",
                  trip: 0,
                  comment,
                  stars: 4,
                  hasPhoto: true,
                  createdAt: new Date().toISOString(),
                },
              ]
            : [],
          average: submissions ? 4 : 0,
          total: submissions,
          more: false,
        },
      });
    }
    if (req.headers()["x-ttb-review"] !== "1")
      errors.push("Missing review header");
    if (req.headers()["content-type"].startsWith("application/json")) {
      if (req.postDataJSON()[0] !== booking.ref) errors.push("Missing booking");
      return route.fulfill({ json: { eligible: submissions ? [] : [0] } });
    }
    const body = req.postDataBuffer().toString("latin1");
    for (const [key, value] of Object.entries({
      ref: booking.ref,
      stars: 4,
      comment,
      consent: true,
    })) {
      if (!body.includes('name="' + key + '"\r\n\r\n' + value))
        errors.push("Missing " + key);
    }
    if (!body.includes('name="photo"')) errors.push("Missing review upload");
    submissions++;
    return route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto(new URL("/en", root).href);
  await page.getByRole("button", { name: "Reviews", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Publish review" });
  await submit.waitFor();
  assert.equal(await submit.isDisabled(), true);
  await dialog.getByText("No reviews yet").waitFor();
  assert.ok(
    await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  );
  await dialog.getByText("4 stars", { exact: true }).locator("..").click();
  await dialog
    .getByRole("textbox", { name: /How was your trip/ })
    .fill(comment);
  const loadPhoto = () =>
    dialog.locator('input[type="file"]').setInputFiles({
      name: "local.jpg",
      mimeType: "image/jpeg",
      buffer: photo,
    });
  await loadPhoto();
  await dialog.getByAltText("Your photo").waitFor();
  await dialog.getByRole("button", { name: "Remove photo" }).click();
  await loadPhoto();
  assert.equal(await submit.isDisabled(), true);
  await dialog.getByRole("checkbox", { name: /I agree/ }).check();
  await submit.click();
  await dialog.getByText(/Your review is now public/).waitFor();
  await dialog.getByText(comment, { exact: true }).waitFor();
  await dialog.getByAltText(/Traveller photo/).waitFor();
  assert.equal(submissions, 1);
  assert.equal(await submit.count(), 0);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(new URL("/th", root).href);
  await page.getByRole("button", { name: "รีวิว", exact: true }).click();
  await dialog.getByText(/ยืนยันการเดินทางแล้ว/).waitFor();
  assert.equal(await dialog.getByText(booking.ref).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Mock reviews passed: eligibility, consent, rating, photo preview, publication and TH/EN feed.",
  );
} finally {
  await browser.close();
}
