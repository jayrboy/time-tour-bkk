import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const image = "/api/tour-images/" + "a".repeat(64);
const customPickup = "f46b08ad-d87c-4f0a-a729-60c90bb43e92";
const pickups = [
  {
    id: "inactive",
    name: ["Old pier", "ท่าเก่า"],
    point: [12, 101],
    extra: false,
    active: false,
  },
  {
    id: "0",
    name: ["Main station", "สถานีกลาง"],
    point: [13.77, 100.5],
    extra: false,
    active: true,
  },
  {
    id: "1",
    name: ["Mall", "ห้าง"],
    point: [13.7, 100.5],
    extra: true,
    active: true,
  },
  {
    id: "hotel",
    name: ["Hotel or address", "โรงแรมหรือที่อยู่"],
    point: [13.7, 100.5],
    extra: false,
    bangkok: true,
    active: true,
  },
  {
    id: customPickup,
    name: ["River pier", "ท่าเรือ"],
    point: [13.71, 100.51],
    extra: true,
    active: true,
  },
];
const tours = [
  "Ayutthaya",
  "Bangkok",
  "Chon Buri",
  "Nakhon Pathom",
  "Archived",
].map((place, id) => ({
  id,
  provinceId: "province-" + id,
  active: id !== 4,
  archived: id === 4,
  order: id === 3 ? 0 : id + 1,
  place: [place, place],
  name: [place + " walk", "ทัวร์" + place],
  description: ["A private day out.", "เที่ยวแบบส่วนตัว"],
  stops: [
    ["Market", "ตลาด"],
    ["Temple", "วัด"],
  ],
  points: [
    [13.82, 100.05],
    [13.819, 100.06],
  ],
  kind: id === 1 ? "airport" : "province",
  minDays: id === 2 ? 2 : 1,
  plans:
    id === 2
      ? [
          {
            id: "option-b",
            name: ["Gardens", "สวน"],
            stops: [["Water gardens", "สวนน้ำ"]],
            points: [[12.854, 100.9]],
          },
        ]
      : [],
  departures:
    id === 3
      ? ["09:00", "11:00"]
      : ["07:30", "08:00", "08:30", "09:00", "09:30"],
  durationMinutes: id === 3 ? 330 : 510,
  baseFare: id === 1 ? 700 : 4000,
  discount: 25,
  maxPassengers: 2,
  image: id === 3 ? image : "thailand",
  gallery: ["sea"],
}));
const date = "2097-05-13";
const snapshot = {
  trip: 3,
  date,
  status: "CONFIRMED",
  ref: "TTB-TEST123",
  locale: "en-GB",
  tourName: tours[3].name,
  count: 2,
  children: 0,
  service: "private",
  slot: "late",
  meetTime: "10:30",
  departureTime: "11:00",
  returnTime: "16:00",
  pickupId: customPickup,
  pickup: ["Historical pier", "ท่าเรือเดิม"],
  pickupPoint: [13.5, 100.25],
  extra: true,
  baseFare: 4000,
  pickupFee: 300,
  subtotal: 4300,
  discountPercent: 25,
  discountAmount: 1075,
  total: 3225,
};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(12000);
  let sessionRows = [snapshot],
    noticeRequests = 0,
    latestQuote;
  const errors = [],
    batches = [],
    quotes = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === image)
      return route.fulfill({
        contentType: "image/jpeg",
        body: readFileSync(new URL("../public/bangkok.jpg", import.meta.url)),
      });
    if (url.pathname === "/api/public")
      return route.fulfill({
        json: {
          tours,
          provinces: [1, 3, 2, 0].map((i) => ({
            id: tours[i].provinceId,
            name: tours[i].place,
            active: true,
          })),
          pickups,
          offline: false,
          version: Number.MAX_SAFE_INTEGER,
          ai: false,
          contactPhone: "02 000 0000",
          contactPhone2: "+66 2 000 0001",
          usdRate: 30,
          chat: false,
          discountEnabled: false,
          baseFare: 3000,
          extraFare: 300,
          discount: 0,
        },
      });
    if (url.pathname === "/api/notifications") {
      const data = req.postDataJSON();
      if (data.action === "read") return route.fulfill({ json: { ok: true } });
      noticeRequests++;
      return route.fulfill({
        json: {
          refs: sessionRows.map((b) => b.ref),
          items: sessionRows.map((b) => ({
            ref: b.ref,
            id: "notice-" + b.ref,
            at: "2026-03-12T12:00:00Z",
            target: "list",
            heading: "Your booking is confirmed",
            body: "Your car is ready for " + b.ref,
            read: false,
          })),
        },
      });
    }
    if (url.pathname !== "/api/trips")
      return route.fulfill({ json: { items: [], refs: [], unread: false } });
    const payload = req.postDataJSON();
    const availability = (i) => ({
      date,
      available: i !== 0,
      status: i === 0 ? "SOLD_OUT" : "OK",
    });
    if (payload.action === "list")
      return route.fulfill({ json: { rows: sessionRows } });
    if (payload.action === "availability")
      return route.fulfill({ json: availability(payload.trip) });
    if (payload.action === "availabilityBatch") {
      batches.push(payload);
      return route.fulfill({ json: { rows: payload.trips.map(availability) } });
    }
    if (payload.action === "quote") {
      quotes.push(payload);
      latestQuote = {
        ...snapshot,
        ...payload,
        tourName: tours[payload.trip].name,
        available: true,
        quoteId: "test",
        checkedAt: date + "T01:00:00Z",
        expiresAt: date + "T01:15:00Z",
        pickup:
          payload.pickupId === "hotel"
            ? [payload.pickupAddress, payload.pickupAddress]
            : ["River pier", "ท่าเรือ"],
        pickupPoint: [13.71, 100.51],
        ...(payload.trip === 1
          ? {
              baseFare: 700,
              pickupFee: 0,
              subtotal: 700,
              discountPercent: 0,
              discountAmount: 0,
              total: 700,
            }
          : {}),
        ...(payload.trip === 2
          ? {
              meetTime: "09:30",
              departureTime: "09:30",
              returnTime: "18:00",
              planName: tours[2].plans[0].name,
              baseFare: 12000,
              subtotal: 12000,
              pickupFee: 0,
              discountAmount: 3000,
              total: 9000,
            }
          : {}),
      };
      return route.fulfill({ json: latestQuote });
    }
    if (payload.action === "book") {
      const row = {
        ...latestQuote,
        ref: "TTB-NEW123",
        pickupPaymentPercent: 50,
      };
      sessionRows = [row];
      return route.fulfill({ json: { row } });
    }
    errors.push(payload.action);
    return route.abort();
  });
  await page.goto(new URL("/?lang=en&date=" + date, root).href);
  const cards = page.locator(".tt-card");
  await cards.first().getByText("Nakhon Pathom walk").waitFor();
  await cards.first().getByText("Available", { exact: true }).waitFor();
  assert.equal(await cards.count(), 4);
  assert.equal(
    await cards.nth(1).locator(".tt-status").innerText(),
    "Sold out",
  );
  assert.deepEqual(
    batches.filter((b) => b.trips.join(",") === "3,0,1,2"),
    [
      {
        action: "availabilityBatch",
        date,
        slot: "morning",
        count: 2,
        service: "private",
        pickupId: "0",
        extra: false,
        trips: [3, 0, 1, 2],
      },
    ],
  );
  assert.equal(await cards.first().locator("img").getAttribute("src"), image);
  assert.match(await cards.first().innerText(), /5 hours 30 min/);
  assert.match(await cards.first().innerText(), /THB 3,000/);
  assert.equal(await page.locator(".tt-foot a[href^='tel:']").count(), 2);
  const currency = page.getByRole("combobox", { name: "Currency" });
  await currency.selectOption("USD");
  assert.match(await cards.first().innerText(), /USD 100.00/);
  await currency.selectOption("THB");
  await page.getByRole("button", { name: "View map" }).click();
  const country = page.locator(".tt-country");
  const provinces = country.locator(".tt-provinces button");
  await country.scrollIntoViewIfNeeded();
  await provinces.first().waitFor();
  // All four custom tours share the same coordinates. Grouping markers must
  // still leave every published province available in master-list order.
  assert.deepEqual(await provinces.allInnerTexts(), [
    "Bangkok",
    "Nakhon Pathom",
    "Chon Buri",
    "Ayutthaya",
  ]);
  const group = country.locator(".tt-map-marker.is-group");
  await group.click();
  const choices = country.locator(".tt-map-choices button");
  await choices.first().waitFor();
  assert.deepEqual(
    await choices.allInnerTexts(),
    await provinces.allInnerTexts(),
  );
  await choices.nth(1).click();
  const stops = country.locator(".tt-stops button");
  await stops.first().waitFor();
  assert.equal(await stops.count(), 2);
  await stops.filter({ hasText: "Temple" }).click();
  const focusedStop = '.tt-stops button[aria-pressed="true"]';
  await country.locator(focusedStop).filter({ hasText: "Temple" }).waitFor();
  const expand = country.getByRole("button", { name: "Expand map" });
  const dialog = page.getByRole("dialog");
  const closeMap = dialog.getByRole("button", { name: "Close map" });
  for (const keyboard of [true, false]) {
    await expand.click();
    await closeMap.waitFor();
    await dialog.locator(".tt-tour-map").waitFor();
    if (keyboard) await closeMap.press("Escape");
    else await closeMap.click();
    await dialog.waitFor({ state: "hidden" });
    await country.locator(focusedStop).filter({ hasText: "Temple" }).waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(
      await cards.first().locator("h3").innerText(),
      "Nakhon Pathom walk",
    );
  }
  await cards.first().getByRole("button").click();
  await page.getByText("A private day out.").waitFor();
  await page.getByRole("button", { name: "Next photo" }).click();
  assert.equal(await page.locator(".tt-gallery span").innerText(), "2 / 2");
  assert.equal(await page.locator(".tt-schedule li").count(), 4);
  await page.locator(".tt-schedule li button").nth(1).click();
  assert.match(
    await page.locator(".tt-map-col .tt-link").getAttribute("href"),
    /query=13\.82,100\.05$/,
  );
  await page.locator(".tt-options .tt-grid-two select").selectOption("late");
  assert.deepEqual(await page.locator(".tt-hours b").allTextContents(), [
    "10:30",
    "11:00",
    "16:00",
  ]);
  await page.getByRole("button", { name: "Add Adults" }).click();
  await page.getByText(/This tour allows up to 2/).waitFor();
  await page.getByRole("button", { name: "Remove Adults" }).click();
  const pickupField = page.getByRole("combobox", { name: "Pickup point" });
  assert.equal(await pickupField.locator("option").count(), 4);
  assert.equal(await pickupField.inputValue(), "0");
  await pickupField.selectOption(customPickup);
  assert.match(
    await page.locator(".tt-meet a").getAttribute("href"),
    /query=13\.71,100\.51$/,
  );
  assert.match(await page.locator(".tt-total").innerText(), /THB 3,225/);
  await page.locator(".tt-map-switch [value=list]").click();
  const itinerary = page.locator(".tt-schedule li strong");
  assert.equal(await itinerary.first().innerText(), "River pier");
  assert.equal(await itinerary.last().innerText(), "River pier");
  await page.getByRole("button", { name: "Check price" }).click();
  await page.getByRole("button", { name: "Go to booking" }).click();
  assert.match(
    await page.locator("#tt-checkout .tt-meet a").innerText(),
    /River pier/,
  );
  assert.equal(quotes[0].trip, 3);
  assert.equal(quotes[0].slot, "late");
  assert.equal(quotes[0].pickupId, customPickup);
  assert.equal(quotes[0].extra, true);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "My trips" }).click();
  await page.locator(".tt-booking").click();
  const previous = page.locator(".tt-receipt .tt-meet a");
  assert.match(await previous.innerText(), /Historical pier/);
  assert.match(await previous.getAttribute("href"), /query=13\.5,100\.25$/);
  const close = () =>
    page.getByRole("button", { name: "Close", exact: true }).click();
  await close();
  sessionRows = [];
  await page.reload();
  await cards.first().getByText("Nakhon Pathom walk").waitFor();
  const notifications = page.getByRole("button", {
    name: "Notifications",
    exact: true,
  });
  assert.equal(await notifications.count(), 0);
  const before = noticeRequests;
  await cards.nth(2).getByRole("button").click();
  assert.equal(await pickupField.inputValue(), "hotel");
  assert.equal(await pickupField.isDisabled(), true);
  assert.equal(await page.locator(".tt-hours b").count(), 1);
  assert.match(await page.locator(".tt-total").innerText(), /THB 700/);
  const bags = page.getByRole("combobox", { name: /Large suitcases/ });
  assert.equal(await bags.inputValue(), "0");
  assert.equal(await bags.locator("option").count(), 3);
  await bags.selectOption("2");
  await page.getByRole("button", { name: "Check price" }).click();
  await page.getByText(/Enter your Bangkok hotel/).waitFor();
  assert.equal(quotes.length, 1);
  await page.locator("#tt-hotel-address").fill("Airport test hotel");
  await page.getByRole("button", { name: "Check price" }).click();
  await page.getByRole("button", { name: "Go to booking" }).click();
  assert.equal(quotes.at(-1).largeBags, 2);
  assert.match(
    await page.locator("#tt-checkout").innerText(),
    /Large suitcases 2/,
  );
  assert.match(
    await page.locator("#tt-checkout").innerText(),
    /Pay 50% when your driver picks you up\s+THB 350/,
  );
  await close();
  await currency.selectOption("USD");
  await cards.nth(3).getByRole("button").click();
  const days = page.getByRole("combobox", { name: "Number of days" });
  assert.equal(await days.inputValue(), "2");
  assert.equal(await bags.count(), 0);
  assert.equal(await days.locator("option[value='1']").count(), 0);
  await days.selectOption("3");
  await page
    .getByRole("combobox", { name: "Itinerary plan" })
    .selectOption("option-b");
  await page.locator(".tt-options .tt-grid-two select").selectOption("last");
  await pickupField.selectOption("hotel");
  await page.locator("#tt-hotel-address").fill("  Test Hotel Bangkok  ");
  assert.equal(await page.locator(".tt-meet a").count(), 0);
  assert.deepEqual(await itinerary.allTextContents(), ["Water gardens"]);
  assert.equal(noticeRequests, before);
  await page.getByRole("button", { name: "Check price" }).click();
  await page.getByRole("button", { name: "Go to booking" }).click();
  const body = quotes.at(-1);
  assert.equal(body.days, 3);
  assert.ok(!("largeBags" in body));
  assert.equal(body.planId, "option-b");
  assert.equal(body.pickupAddress, "Test Hotel Bangkok");
  assert.equal(body.extra, false);
  assert.equal(body.slot, "last");
  assert.ok(batches.every((b) => !("pickupAddress" in b)));
  assert.match(await page.locator("#tt-checkout").innerText(), /USD 300.00/);
  await page.locator("input[name=name]").fill("Test Traveller");
  await page.locator("input[name=email]").fill("guest@example.test");
  await page.locator("input[name=accepted]").check();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await page
    .locator(".tt-receipt")
    .getByText(/Your car is ready for TTB-NEW123/)
    .waitFor();
  assert.equal(await page.locator(".tt-receipt a[href^='tel:']").count(), 2);
  assert.match(
    await page.locator(".tt-receipt").innerText(),
    /Pay 50% when your driver picks you up\s+THB 4,500/,
  );
  await close();
  await notifications.click();
  assert.equal(await page.getByRole("dialog").locator("form").count(), 0);
  await page.getByText(/Your car is ready for TTB-NEW123/).click();
  await page.locator(".tt-receipt").waitFor();
  await page.reload();
  await notifications.click();
  await page.getByText(/Your car is ready for TTB-NEW123/).waitFor();
  sessionRows = [];
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await page.getByText(/No bookings on this device/).waitFor();
  assert.equal(await page.getByText(/TTB-NEW123/).count(), 0);
  await close();
  assert.equal(await notifications.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Passenger catalogue order, batch availability, custom map, gallery, price, capacity and schedule passed",
  );
} finally {
  await browser.close();
}
