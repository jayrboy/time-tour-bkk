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
  tours: ["Old city", "Chinatown", "Coast"].map((label) => ({
    name: [label, label],
    active: true,
    ...(label === "Old city" && {
      departures: ["07:30", "08:30"],
      durationMinutes: 660,
    }),
    stops: [
      ["A", "ก"],
      ["B", "ข"],
      ["C", "ค"],
    ],
  })),
  baseFare: 3000,
  extraFare: 300,
  discountEnabled: true,
  discount: 10,
  discountStart: "",
  discountEnd: "",
  templates: config.templates,
};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 850 } });
  page.setDefaultTimeout(10000);
  const errors = [],
    requests = [];
  let uploaded = 0,
    version = 1;
  const imagePath = "/api/tour-images/" + "a".repeat(64);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === imagePath)
      return route.fulfill({
        path: "public/bangkok.jpg",
        contentType: "image/jpeg",
      });
    if (url.pathname === "/api/tour-images" && req.method() === "POST") {
      if (
        req.headers()["x-ttb-upload"] !== "1" ||
        !req.headers()["content-type"].startsWith("multipart/form-data")
      )
        errors.push("Invalid upload request");
      uploaded++;
      return route.fulfill({ json: { image: imagePath } });
    }
    if (url.pathname === "/api/admin") {
      const body = req.postDataJSON();
      if (body.action === "session")
        return route.fulfill({
          json: {
            user: { id: "admin", role: "admin" },
            canEdit: ["tours"],
            environment: "UAT",
          },
        });
      if (body.action === "notices")
        return route.fulfill({ json: { items: [] } });
      if (body.action === "config")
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
      if (["draft", "publish"].includes(body.action)) {
        requests.push(body);
        if (body.action === "publish") {
          values.tours = body.patch.tours;
          version++;
        }
        return route.fulfill({ json: { ok: true } });
      }
    }
    errors.push("Unexpected API call " + url.pathname);
    return route.abort();
  });
  await page.goto(new URL("/admin?area=tours&lang=en", root).href);
  const panel = page.locator(".work");
  const field = (name) =>
    panel.getByLabel(new RegExp("^" + RegExp.escape(name) + "\\s*\\*?$"));
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const preview = panel.getByRole("region", { name: "Live preview" });
  const fit = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Tour editor overflows",
    );
  const minutes = field("Duration (min)");
  await panel.getByRole("table", { name: "Tour list" }).waitFor();
  assert.ok(await minutes.evaluate((el) => el.required));
  await minutes.fill("480");
  assert.match(await preview.innerText(), /Meet 07:00 · Travel 07:30–15:00/);
  await minutes.fill("660");
  await button("Add tour").click();
  await field("Reason for change").fill("Customer test");
  assert.ok(await button("Publish").isDisabled());
  for (const [key, english, thai] of [
    ["Title", "Hills", "ชมเขา"],
    ["Province", "Chiang Mai", "เชียงใหม่"],
    ["Stop 1", "Park", "สวน"],
  ]) {
    await field(key + " · EN").fill(english);
    await field(key + " · TH").fill(thai);
  }
  await field("Published").check();
  const kind = panel.locator("select#tour-kind");
  await kind.selectOption("airport");
  assert.equal(await field("Tour fare (THB)").inputValue(), "700");
  assert.equal(await field("Minimum days").count(), 0);
  assert.equal(await field("Web discount (%)").count(), 0);
  assert.equal(await minutes.inputValue(), "120");
  assert.match(await preview.innerText(), /One way/);
  assert.doesNotMatch(await preview.innerText(), /07:30–/);
  await kind.selectOption("province");
  assert.equal(await minutes.inputValue(), "510");
  assert.match(await preview.innerText(), /8 hours 30 min per day/);
  assert.match(await panel.innerText(), /07:30 – 16:00/);
  assert.match(await panel.innerText(), /09:30 – 18:00/);
  for (const invalid of ["", "59", "480.5", "855"]) {
    await minutes.fill(invalid);
    assert.equal(await minutes.getAttribute("aria-invalid"), "true");
    assert.ok(await button("Publish").isDisabled());
    assert.doesNotMatch(await panel.innerText(), /NaN/);
  }
  await minutes.fill("854");
  assert.match(await preview.innerText(), /09:30–23:44/);
  assert.ok(await button("Publish").isEnabled());
  await minutes.fill("480");
  await kind.selectOption("bangkok");
  assert.equal(await minutes.inputValue(), "480");
  await kind.selectOption("province");
  assert.equal(await minutes.inputValue(), "480");
  await page.getByRole("button", { name: "TH", exact: true }).click();
  assert.equal(await field("ระยะเวลา (นาที)").inputValue(), "480");
  const thai = panel.getByRole("region", { name: "ตัวอย่างแบบสด" });
  assert.match(await thai.innerText(), /8 ชม\. ต่อวัน/);
  assert.match(await thai.innerText(), /เดินทาง 07:30–15:30/);
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await field("Tour fare (THB)").fill("5000");
  await field("Web discount (%)").fill("20");
  await field("Minimum days").fill("2");
  await field("Passengers (1–4)").fill("3");
  await button("Add stop").click();
  await field("Stop 2 · EN").fill("Mountain");
  await field("Stop 2 · TH").fill("ภูเขา");
  await field("Latitude · 2").fill("18.7");
  await field("Longitude · 2").fill("98.9");
  await button("Move up Stop 2").click();
  await button("Add plan").click();
  assert.equal(await field("Stop 1 · EN").inputValue(), "Mountain");
  await field("Plan name · EN").fill("Riverside");
  await field("Plan name · TH").fill("ริมแม่น้ำ");
  await field("Stop 1 · EN").fill("River");
  await field("Stop 1 · TH").fill("แม่น้ำ");
  await panel.locator("select#edit-plan").selectOption("");
  assert.equal(await field("Stop 1 · EN").inputValue(), "Mountain");
  await button("Move tour up").click();
  assert.equal(await panel.locator("input[type=file]").count(), 2);
  await button("Add photo")
    .locator('input[type="file"]')
    .setInputFiles("public/bangkok.jpg");
  await button("Use as cover 1").click();
  assert.equal(uploaded, 1);
  assert.equal(await preview.locator("img").getAttribute("src"), imagePath);
  const text = await preview.innerText();
  for (const fragment of ["Hills", "ชมเขา", "Mountain → Park"])
    assert.ok(text.includes(fragment), fragment);
  assert.match(text, /8 hours per day/);
  assert.match(text, /07:30–15:30/);
  assert.match(await panel.innerText(), /09:30 – 17:30/);
  await fit();
  await page.setViewportSize({ width: 1400, height: 980 });
  await fit();
  assert.deepEqual(requests, []);
  await button("Publish").click();
  assert.deepEqual(requests, []);
  await button("Confirm publication").click();
  await panel.getByText(/UAT · v2/).waitFor();
  assert.equal(requests.length, 1);
  const { tours } = requests[0].patch;
  assert.deepEqual(
    tours.map((t) => t.id),
    [0, 1, 2, 3],
  );
  assert.deepEqual(
    tours.map((t) => t.order),
    [0, 1, 3, 2],
  );
  assert.deepEqual(tours[3].points[0], [18.7, 98.9]);
  assert.equal(tours[3].image, imagePath);
  assert.equal(tours[3].maxPassengers, 3);
  assert.equal(tours[3].minDays, 2);
  assert.equal(tours[3].kind, "province");
  assert.equal(tours[3].baseFare, 5000);
  assert.equal(tours[3].discount, 20);
  assert.equal(tours[3].durationMinutes, 480);
  assert.deepEqual(tours[3].departures, [
    "07:30",
    "08:00",
    "08:30",
    "09:00",
    "09:30",
  ]);
  assert.equal(tours[3].plans.length, 1);
  assert.deepEqual(tours[3].plans[0].stops[0], ["River", "แม่น้ำ"]);
  assert.deepEqual(tours[3].stops[0], ["Mountain", "ภูเขา"]);
  await panel.getByRole("button", { name: /Hills/ }).click();
  await button("Archive tour").click();
  await button("Restore as closed").click();
  assert.equal(await field("Published").isChecked(), false);
  await button("Archive tour").click();
  await field("Reason for change").fill("End of season");
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin") &&
      response.request().postDataJSON()?.action === "draft",
  );
  await button("Save draft").click();
  await saved;
  assert.equal(requests[1].action, "draft");
  assert.equal(requests[1].patch.tours[3].archived, true);
  assert.equal(requests[1].patch.tours[3].active, false);
  assert.deepEqual(errors, []);
  console.log(
    "Tour creation, uploads, ordering, rates, draft, publication and archive passed.",
  );
} finally {
  await browser.close();
}
