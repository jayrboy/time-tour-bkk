import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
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
const values = {
  tours: [
    {
      name: ["City trip", "เที่ยวเมือง"],
      active: true,
      stops: [
        ["A", "ก"],
        ["B", "ข"],
        ["C", "ค"],
      ],
    },
  ],
  usdRate: 32,
  usdAuto: false,
  depositPercent: 20,
  contactPhone: "",
  contactPhone2: "",
  baseFare: 3000,
  extraFare: 300,
  discountEnabled: true,
  discount: 10,
  discountStart: "2099-01-01T00:00:00Z",
  discountEnd: "",
  chat: true,
  ai: true,
  qr: true,
  simulation: "OK",
  quoteMinutes: 15,
  reminders: true,
  leadMinutes: 60,
  templates: config.templates.map((m) => ({
    heading: m.title ?? m.subject,
    body: m.body,
    enabled: true,
  })),
};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let role = "admin";
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const action = req.postDataJSON()?.action;
    if (url.pathname === "/api/admin") {
      if (action === "session")
        return route.fulfill({
          json: {
            user: { id: role, role },
            canEdit: Object.keys(values),
            environment: "UAT",
          },
        });
      if (action === "notices") return route.fulfill({ json: { items: [] } });
      if (action === "config")
        return route.fulfill({
          json: {
            active: { _id: 1, values, actor: "system" },
            draft: null,
            templates: config.templates,
            preview: config.templatePreviewData,
          },
        });
    }
    errors.push("Unexpected API call " + action);
    return route.abort();
  });
  const panel = page.locator(".work");
  const preview = panel.getByRole("region", {
    name: /Live preview|ตัวอย่างแบบสด/,
  });
  async function open(area, lang = "en") {
    await page.goto(
      new URL("/admin?area=" + area + "&lang=" + lang, root).href,
    );
    await panel.getByLabel(/Reason for change|เหตุผลที่แก้ไข/).waitFor();
    assert.equal(await preview.count(), 1, area + " needs a preview");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      area + " overflows",
    );
  }
  await open("tours", "th");
  await panel.getByLabel("ชื่อทัวร์ · TH").fill("ชมวัด");
  await panel.getByLabel("จุดที่ 1 · EN").fill("Market");
  await panel.getByLabel("เปิดขาย").uncheck();
  await preview.scrollIntoViewIfNeeded();
  await preview.locator("img").evaluate((img) => img.decode());
  assert.match(await preview.innerText(), /ชมวัด/);
  assert.match(await preview.innerText(), /Market/);
  assert.match(await preview.innerText(), /ปิดขาย/);
  await open("pricing");
  await panel.getByLabel("Private car (THB)").fill("1e-10");
  await preview.getByRole("alert").waitFor({ timeout: 2500 });
  await panel.getByLabel("Private car (THB)").fill("4000");
  const prices = await preview.innerText();
  for (const s of ["WEB", "ADMIN", "4,000", "4,300", "3,600", "3,870"])
    assert.ok(prices.includes(s), s);
  assert.match(prices, /USD 125.00/);
  assert.match(prices, /Deposit preview.+THB 800/);
  await panel.getByLabel("Contact phone 1").fill("092-257-8652");
  assert.match(await preview.innerText(), /092-257-8652/);
  await open("notifications/templates");
  const templates = panel.getByRole("table", { name: "Message templates" });
  await panel
    .getByRole("searchbox", { name: "Search templates" })
    .fill("TRIP_DAY");
  const choices = templates.getByRole("button");
  assert.equal(await choices.count(), 4);
  await choices.nth(1).click();
  assert.equal(await choices.nth(1).getAttribute("aria-pressed"), "true");
  await choices.first().click();
  await panel
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Ticket {{bookingRef}}");
  assert.match(await preview.innerText(), /Ticket TTB-DEMO-001/);
  await panel
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("{{unknown}}");
  await preview.getByRole("alert").waitFor();
  await open("notifications/rules");
  await panel.getByLabel(/Minutes before meeting/).fill("1440");
  assert.match(await preview.innerText(), /00:00/);
  role = "developer";
  await open("developer/settings");
  await panel.getByLabel("Passenger chat").uncheck();
  assert.match(await preview.innerText(), /Chat is off/);
  assert.deepEqual(errors, []);
  console.log(
    "Live previews reflect unsaved settings without writing or publishing.",
  );
} finally {
  await browser.close();
}
