import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const root = new URL(process.env.TEST_ROOT || "http://127.0.0.1:3000");
if (!["127.0.0.1", "localhost", "[::1]"].includes(root.hostname))
  throw Error("Use a local test server with a fresh test database.");
const executablePath =
  process.env.CHROME_BIN ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find(existsSync);
const out = process.env.UI_SNAPSHOTS;
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === root.origin
      ? route.continue()
      : route.abort(),
  );
  const [response] = await Promise.all([
    page.waitForResponse(new URL("/api/public", root).href),
    page.goto(new URL("/?lang=en&date=2097-05-13", root).href, {
      waitUntil: "domcontentloaded",
    }),
  ]);
  assert.equal(response.status(), 200);
  const { tours, offline } = await response.json();
  assert.equal(offline, false, "Expected the isolated local database");
  const dialog = page.getByRole("dialog");
  const departure = dialog.getByRole("combobox", { name: "Departure" });
  const cardFor = (tour) =>
    page.locator(".tt-card").filter({
      has: page.getByText(tour.name[0], { exact: true }),
    });
  const checkPhoto = async (image, name) => {
    await image.scrollIntoViewIfNeeded();
    const path = await image.evaluate(async (img) => {
      await img.decode();
      const src = new URL(img.currentSrc);
      return src.searchParams.get("url") ?? src.pathname;
    });
    assert.equal(path, `/covers/${name}.webp`);
  };
  const checkMobile = async (name, focus) => {
    await focus.scrollIntoViewIfNeeded();
    const spills = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "html,.tt-content,.tt-cards,.tt-schedule,.tt-gallery",
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className || e.tagName),
    );
    assert.deepEqual(spills, [], name + " overflows the mobile viewport");
    if (out)
      await page.screenshot({
        path: out + "/" + name + ".png",
        animations: "disabled",
      });
  };
  const slots = [
    "07:30 – 14:30",
    "08:00 – 15:00",
    "08:30 – 15:30",
    "09:00 – 16:00",
    "09:30 – 16:30",
    "10:00 – 17:00",
    "10:30 – 17:30",
  ];
  for (const [id, slug, expected] of [
    [11, "ko-kret", slots],
    [12, "ancient-city", slots.slice(2)],
  ]) {
    const tour = tours[id];
    assert.equal(tour.image, "/api/covers/" + slug);
    assert.equal(tour.durationMinutes, 420);
    assert.equal(tour.baseFare, 1200);
    assert.equal(tour.discount, 0);
    assert.deepEqual(
      tour.departures,
      expected.map((row) => row.slice(0, 5)),
    );
    const card = cardFor(tour);
    await checkPhoto(card.locator("img"), slug);
    assert.equal(
      (await card.locator(".tt-duration").innerText()).trim(),
      "7 hours",
    );
    assert.equal(
      await card.locator(".tt-price-line strong").innerText(),
      "THB 1,200",
    );
    assert.equal(await card.locator(".tt-off, s").count(), 0);
    await checkMobile(slug + "-card", card);
    await card.getByRole("button").click();
    await departure.waitFor();
    assert.deepEqual(
      await departure.locator("option").allTextContents(),
      expected,
    );
    await departure.selectOption({ label: expected.at(-1) });
    assert.deepEqual(await dialog.locator(".tt-hours b").allTextContents(), [
      "10:30",
      "17:30",
    ]);
    assert.equal(
      await dialog.locator(".tt-total strong").innerText(),
      "THB 1,200",
    );
    assert.equal(await dialog.locator(".tt-savings").count(), 0);
    const due = dialog
      .locator(".tt-breakdown > div")
      .filter({ hasText: /Pay 50%/ });
    assert.equal(await due.locator("strong").innerText(), "THB 600");
    if (id === 12)
      assert.match(
        await dialog.locator(".tt-policy").innerText(),
        /Ancient City admission tickets/,
      );
    await checkMobile(slug + "-options", departure);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  }

  await cardFor(tours[0]).getByRole("button").click();
  await departure.selectOption("morning");
  await dialog
    .getByRole("combobox", { name: "Itinerary plan" })
    .selectOption("ayothaya-market");
  const visits = [
    ["Wat Phanan Choeng", "09:00–09:45", "phanan-choeng"],
    ["Ayothaya Floating Market", "10:15–12:00", "ayothaya-market"],
  ];
  for (const [name, time, slug] of visits) {
    const stop = dialog.locator(".tt-schedule li").filter({ hasText: name });
    assert.equal(await stop.locator("time").innerText(), time);
    await checkPhoto(stop.locator("img"), slug);
  }
  assert.equal(
    await dialog.locator(".tt-timetable-note strong").innerText(),
    "07:30–16:00",
  );
  await checkMobile("ayothaya-itinerary", dialog.locator(".tt-schedule ol"));
  for (const [, , slug] of visits) {
    await dialog.getByRole("button", { name: "Next photo" }).click();
    const gallery = dialog.locator(".tt-gallery");
    await checkPhoto(gallery.locator("img"), slug);
    await checkMobile(slug, gallery);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Mobile short tours, pickup times, fares, photos and Ayothaya itinerary passed",
  );
} finally {
  await browser.close();
}
