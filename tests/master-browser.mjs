import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import ExcelJS from "exceljs";
import config from "../app/server/communication.json" with { type: "json" };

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
const output = process.env.UI_SNAPSHOTS;
if (output) mkdirSync(output, { recursive: true });
const values = {
  baseFare: 3000,
  extraFare: 300,
  discountEnabled: true,
  discount: 10,
  discountStart: "",
  discountEnd: "",
  usdRate: 35,
  usdAuto: false,
  depositPercent: 0,
  contactPhone: "",
  contactPhone2: "",
  templates: config.templates,
  provinces: [
    { id: "bangkok", name: ["Bangkok", "กรุงเทพฯ"], active: true },
    { id: "chon-buri", name: ["Chon Buri", "ชลบุรี"], active: true },
  ],
  pickups: [
    {
      id: "0",
      name: ["Victory Monument", "อนุสาวรีย์ชัยสมรภูมิ"],
      active: true,
      point: [13.76, 100.53],
      bangkok: true,
      extra: false,
    },
  ],
  tours: [
    {
      id: 0,
      name: ["City tour", "ชมเมือง"],
      place: ["Bangkok", "กรุงเทพฯ"],
      provinceId: "bangkok",
      image: "bangkok",
      gallery: [],
      active: true,
      archived: false,
      description: ["", ""],
      stops: [["Temple", "วัด"]],
      points: [[13.75, 100.52]],
      durationMinutes: 510,
      minDays: 1,
      kind: "bangkok",
      plans: [],
      order: 0,
      maxPassengers: 4,
      departures: ["07:30", "08:00", "08:30", "09:00", "09:30"],
      baseFare: null,
      discount: null,
    },
  ],
};
let version = 1;
const writes = [],
  fileEvents = [],
  tripRequests = [],
  errors = [];
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 360, height: 900 },
  });
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/trips" && req.method() === "POST") {
      const body = req.postDataJSON();
      if (body.action === "adminList") {
        return route.fulfill({
          json: {
            tours: [
              {
                ...values.tours[0],
                kind: "province",
                minDays: 2,
                plans: [{ id: "river", name: ["River", "แม่น้ำ"] }],
              },
            ],
            pickups: [
              {
                id: "1",
                active: false,
                extra: true,
                name: ["Retired", "ปิดใช้"],
                point: [13.7, 100.5],
              },
              ...values.pickups,
              {
                id: "hotel",
                name: ["Hotel", "โรงแรม"],
                bangkok: true,
                active: true,
                extra: false,
              },
            ],
            rows: [
              {
                ref: "TTB-DEMO-001",
                date: "2099-03-01",
                slot: "morning",
                trip: 0,
                pickupId: "1",
                pickup: ["Historic pickup", "จุดรับเดิม"],
                extra: true,
                meetTime: "07:00",
                status: "CONFIRMED",
                channel: "WEB",
                locale: "en-GB",
                scheduleVersion: 1,
                count: 1,
                children: 0,
                total: 3300,
                pickupPaymentPercent: 50,
                subtotal: 3300,
                discountAmount: 0,
              },
            ],
            blocks: [],
            closures: [],
          },
        });
      }
      if (body.action === "reschedule") {
        tripRequests.push(body);
        return route.fulfill({ json: { ok: true } });
      }
      if (body.action === "adminQuote") {
        tripRequests.push(body);
        return route.fulfill({
          json: {
            quoteId: "test",
            available: true,
            baseFare: 3000,
            pickupFee: 300,
            total: 3300,
            expiresAt: "2099-03-01T01:00:00Z",
            pickup:
              body.pickupId === "hotel"
                ? ["Hotel", "โรงแรม"]
                : values.pickups[0].name,
            pickupAddress: body.pickupAddress,
          },
        });
      }
    }
    if (url.pathname === "/api/admin" && req.method() === "POST") {
      const body = req.postDataJSON();
      switch (body.action) {
        case "session":
          return route.fulfill({
            json: {
              user: { id: "admin", role: "admin" },
              canEdit: [
                "tours",
                "pickups",
                "provinces",
                "usdRate",
                "usdAuto",
                "contactPhone",
                "contactPhone2",
                "depositPercent",
              ],
              environment: "UAT",
            },
          });
        case "notices":
          return route.fulfill({ json: { items: [] } });
        case "auditFile":
          fileEvents.push(body);
          return route.fulfill({ json: { ok: true } });
        case "config":
          return route.fulfill({
            json: {
              active: {
                _id: version,
                values,
                actor: "admin",
                createdAt: "2026-12-01T00:00:00Z",
              },
              draft: null,
              templates: config.templates,
              preview: config.templatePreviewData,
            },
          });
        case "publish":
          writes.push(body);
          Object.assign(values, body.patch);
          version++;
          return route.fulfill({ json: { ok: true } });
      }
    }
    errors.push("Unexpected API request " + url.pathname);
    return route.abort();
  });
  const panel = page.locator(".work");
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const field = (name) =>
    panel.getByLabel(new RegExp("^" + RegExp.escape(name) + "\\s*\\*?$"));
  const visible = field("Show in dropdown");
  const preview = panel.getByRole("region", { name: "Live preview" });
  const options = preview.locator('select[lang="en"] option');
  async function layout(name) {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name + " overflows",
    );
    if (output)
      await page.screenshot({
        path: join(output, "master-" + name + ".png"),
        fullPage: true,
        animations: "disabled",
      });
  }
  await page.goto(new URL("/admin?area=master-data&lang=en", root).href);
  await visible.waitFor();
  const [template] = await Promise.all([
    page.waitForEvent("download"),
    button("Excel template").click(),
  ]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await template.path());
  const sheet = workbook.getWorksheet("provinces");
  assert.equal(sheet.getCell("A2").value, "bangkok");
  sheet.getCell("B2").value = "Bangkok City";
  sheet.getRow(4).values = ["", "Nan", "น่าน", "Yes"];
  const choose = async (buffer) => {
    const [picker] = await Promise.all([
      page.waitForEvent("filechooser"),
      button("Import Excel").click(),
    ]);
    await picker.setFiles({
      name: "provinces.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
    });
  };
  const modal = page.getByRole("dialog");
  const apply = modal.getByRole("button", { name: "Apply to editor" });
  const cancel = modal.getByRole("button", { name: "Cancel" });
  await choose(Buffer.from("not a spreadsheet"));
  await modal.getByRole("alert").waitFor();
  assert.ok(await apply.isDisabled());
  await cancel.click();
  await modal.waitFor({ state: "hidden" });
  const buffer = await workbook.xlsx.writeBuffer();
  await choose(buffer);
  await modal.getByText("New 1 · Updated 1").waitFor();
  await layout("import-mobile");
  await cancel.click();
  await modal.waitFor({ state: "hidden" });
  assert.equal(await options.count(), 2);
  await choose(buffer);
  await apply.click();
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual(await options.allTextContents(), [
    "Bangkok City",
    "Chon Buri",
    "Nan",
  ]);
  assert.ok(await button("Publish").isDisabled());
  assert.deepEqual(writes, []);
  assert.deepEqual(
    fileEvents.map(({ outcome, count }) => [outcome, count]),
    [
      ["started", 0],
      ["completed", 2],
      ["started", 0],
      ["failed", 0],
      ["started", 0],
      ["cancelled", 0],
      ["started", 0],
      ["completed", 2],
    ],
  );
  assert.ok(
    fileEvents.every(
      (event) =>
        Object.keys(event).sort().join(",") ===
        "action,count,operation,outcome,requestId",
    ),
  );
  await page.reload();
  await visible.waitFor();
  assert.ok(
    await visible.isDisabled(),
    "Active tour requires its linked province",
  );
  await field("Reason for change").fill("New region and pickup");
  await button("Add province").click();
  assert.ok(await button("Publish").isDisabled());
  await button("Remove new option").click();
  assert.equal(await options.count(), 2);
  await button("Add province").click();
  await field("Province · EN").fill("Bangkok");
  await field("Province · TH").fill("เชียงใหม่");
  assert.ok(await button("Publish").isDisabled(), "Duplicate English name");
  await field("Province · EN").fill("Chiang Mai");
  await button("Move up").click();
  assert.deepEqual(await options.allTextContents(), [
    "Bangkok",
    "Chiang Mai",
    "Chon Buri",
  ]);
  await panel.getByRole("button", { name: /Chon Buri/ }).click();
  await visible.uncheck();
  assert.equal(await options.count(), 2);
  await visible.check();
  assert.equal(await options.count(), 3);
  await visible.uncheck();
  await layout("provinces-mobile");
  await panel.getByRole("tab", { name: "Pickup points" }).click();
  assert.ok(await visible.isDisabled(), "Cannot hide last pickup");
  await button("Add pickup").click();
  await field("Pickup point · TH").fill("นนทบุรี");
  await field("Pickup point · EN").fill("Nonthaburi");
  await field("Latitude").fill("91");
  await field("Longitude").fill("100.51");
  assert.ok(await button("Publish").isDisabled(), "Invalid latitude");
  await field("Latitude").fill("13.86");
  const bangkok = field("Bangkok pickup (free)");
  const extra = panel.getByLabel(/Extra pickup fee/);
  assert.ok(await extra.isDisabled());
  await bangkok.uncheck();
  await extra.check();
  await bangkok.check();
  assert.equal(await extra.isChecked(), false);
  await bangkok.uncheck();
  await extra.check();
  await button("Move up").click();
  assert.match(await options.first().innerText(), /Nonthaburi.*300/);
  await page.setViewportSize({ width: 1440, height: 950 });
  await layout("pickups-desktop");
  await button("Publish").click();
  assert.deepEqual(writes, []);
  await button("Confirm publication").click();
  await panel.getByText(/UAT · v2/).waitFor();
  const { pickups, provinces } = writes[0].patch;
  assert.deepEqual(Object.keys(writes[0].patch).sort(), [
    "pickups",
    "provinces",
  ]);
  assert.equal(provinces[0].id, "bangkok");
  assert.equal(provinces[2].active, false);
  assert.equal(pickups[0].extra, true);
  assert.equal(pickups[0].bangkok, false);
  assert.deepEqual(pickups[0].point, [13.86, 100.51]);
  assert.equal(pickups[1].id, "0");
  for (const id of [pickups[0].id, provinces[1].id])
    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  await panel.getByRole("button", { name: /Chiang Mai/ }).click();
  assert.equal(await button("Remove new option").count(), 0);
  await page.goto(new URL("/admin?area=tours&lang=th", root).href);
  await button("เพิ่มทัวร์").click();
  const province = panel.locator("select#tour-province");
  assert.equal(await province.locator("option[value='chon-buri']").count(), 0);
  await province.selectOption(provinces[1].id);
  const tourPreview = panel.getByRole("region", { name: "ตัวอย่างแบบสด" });
  assert.match(await tourPreview.innerText(), /เชียงใหม่/);
  assert.match(await tourPreview.innerText(), /Chiang Mai/);
  await page.goto(new URL("/admin?area=pricing&lang=en", root).href);
  await field("Reason for change").fill("Set payment display");
  await field("Use the daily Frankfurter exchange rate").check();
  await field("THB per USD").fill("34.555");
  assert.ok(await button("Publish").isDisabled());
  await field("THB per USD").fill("34.55");
  await field("Deposit (%)").fill("101");
  assert.ok(await button("Publish").isDisabled());
  await field("Deposit (%)").fill("25");
  await field("Contact phone 1").fill("invalid");
  assert.ok(await button("Publish").isDisabled());
  await field("Contact phone 1").fill("+66 2 000 0000");
  await field("Contact phone 2").fill("080 000 0000");
  assert.ok(await button("Publish").isEnabled());
  assert.match(await panel.innerText(), /Card payments are off/);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(new URL("/admin?area=operations&lang=en", root).href);
  const bookings = panel.getByRole("table", { name: "Bookings" });
  await bookings.getByRole("rowheader", { name: /TTB-DEMO-001/ }).waitFor();
  await bookings.getByRole("button", { name: /^Details/ }).click();
  await button("Change trip").waitFor();
  await layout("bookings-wide");
  const { left, right } = await field("Search bookings").evaluate((input) => {
    const sidebar = document
      .querySelector(".admin-navigation")
      .getBoundingClientRect();
    const search = input.closest(".panel").getBoundingClientRect();
    return {
      left: search.left - sidebar.right,
      right: document.documentElement.clientWidth - search.right,
    };
  });
  assert.ok(
    left >= 0 && Math.abs(left - right) <= 1,
    `Uneven booking panel gutters: ${left}px after sidebar, ${right}px on right`,
  );
  const booking = panel.getByRole("article");
  const payment = booking.locator(".booking-payment");
  assert.match(await payment.innerText(), /THB 1,650/);
  const position = async (element) => (await element.boundingBox()).x;
  const pickupDetails = booking.locator(".booking-overview > div").first();
  const contact = booking.locator(".booking-overview > div").nth(1);
  assert.ok((await position(pickupDetails)) < (await position(contact)));
  assert.ok((await position(contact)) < (await position(payment)));
  await page.setViewportSize({ width: 360, height: 800 });
  await layout("bookings-mobile");
  assert.equal(await position(pickupDetails), await position(payment));
  await page.setViewportSize({ width: 1366, height: 900 });
  await layout("bookings-laptop");
  await button("Change trip").click();
  assert.match(await panel.innerText(), /Historic pickup/);
  const pickup = panel.locator('select[name="pickupId"]');
  assert.equal(
    await pickup.inputValue(),
    "",
    "Retired pickup must be explicitly replaced",
  );
  assert.equal(await pickup.locator('option[value="1"]').count(), 0);
  await pickup.selectOption("0");
  await button("Save changes").click();
  await button("Change trip").waitFor();
  assert.equal(tripRequests[0].action, "reschedule");
  assert.equal(tripRequests[0].pickupId, "0");
  assert.equal(tripRequests[0].extra, false);
  await panel.getByRole("tab", { name: "New booking" }).click();
  assert.equal(await pickup.inputValue(), pickups[0].id);
  assert.deepEqual(await pickup.locator("option").allTextContents(), [
    "Nonthaburi",
    "Victory Monument",
    "Hotel",
  ]);
  assert.equal(await panel.locator('select[name="days"]').inputValue(), "2");
  assert.equal(await panel.locator('select[name="slot"] option').count(), 5);
  await panel.locator('select[name="planId"]').selectOption("river");
  await button("Check price and availability").click();
  await button("Confirm booking").waitFor();
  assert.match(await panel.locator(".preview").innerText(), /Nonthaburi/);
  assert.equal(tripRequests[1].action, "adminQuote");
  assert.equal(tripRequests[1].pickupId, pickups[0].id);
  assert.equal(tripRequests[1].extra, true);
  assert.equal(tripRequests[1].days, 2);
  assert.equal(tripRequests[1].planId, "river");
  await button("Edit trip").click();
  await pickup.selectOption("hotel");
  await panel
    .locator('input[name="pickupAddress"]')
    .fill("  Bangkok Hotel, 10 Example Road  ");
  await button("Check price and availability").click();
  await button("Confirm booking").waitFor();
  assert.equal(tripRequests[2].pickupId, "hotel");
  assert.equal(tripRequests[2].pickupAddress, "Bangkok Hotel, 10 Example Road");
  assert.equal(tripRequests[2].extra, false);
  assert.equal(tripRequests.length, 3);
  assert.equal(writes.length, 1);
  assert.deepEqual(errors, []);
  console.log(
    "Master dropdowns, validation, ordering, hiding, tour selection, reschedule and manual quote pickups passed.",
  );
} finally {
  await browser.close();
}
