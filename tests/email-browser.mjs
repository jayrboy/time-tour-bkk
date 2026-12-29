import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const root = new URL(process.env.TEST_ROOT || "http://127.0.0.1:3000");
if (!["localhost", "127.0.0.1", "[::1]"].includes(root.hostname))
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
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(12000);
  const errors = [],
    saved = [];
  const defaults = {
    deliveryMode: "SIMULATE",
    fromName: "TimeTourBKK",
    fromAddress: "booking@example.invalid",
    replyTo: "support@example.invalid",
    maxRetries: 2,
    quotaAlertPercent: 80,
  };
  let production = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root.origin) {
      errors.push("Unexpected external request");
      return route.abort();
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const body = req.postDataJSON() ?? {};
    if (url.pathname === "/api/admin" && body.action === "session")
      return route.fulfill({
        json: {
          user: { id: "admin", role: "admin" },
          environment: production ? "Production" : "UAT",
          canEdit: [],
        },
      });
    if (url.pathname === "/api/admin" && body.action === "notices")
      return route.fulfill({ json: { items: [] } });
    if (url.pathname === "/api/admin/email") {
      if (body.action === "get")
        return route.fulfill({
          json: {
            version: saved.length,
            actor: "admin",
            createdAt: new Date().toISOString(),
            value: saved.at(-1)?.value ?? defaults,
            status: saved.at(-1)?.value.deliveryMode ?? "SIMULATE",
            setup: {
              production,
              hasKey: production,
              approved: production ? "booking@company.test" : null,
              ready: production,
            },
            quotas: [
              { used: null, limit: 100 },
              { used: null, limit: 3000 },
            ],
            preview: {
              enabled: true,
              subject: body.lang ? "ยืนยันการจอง" : "Booking confirmed",
              text: "TTB-DEMO-001",
            },
          },
        });
      if (body.action === "save") {
        saved.push(body);
        return route.fulfill({ json: { ok: true } });
      }
    }
    errors.push("Unexpected API action " + body.action);
    return route.abort();
  });

  const form = page.locator(".work form");
  const open = async (lang) =>
    page.goto(new URL("/admin?area=email&lang=" + lang, root).href);
  const mode = form.getByRole("combobox").first();
  const submit = form.locator('button[type="submit"]');
  await open("th");
  const thai = form.getByRole("region", { name: "ตัวอย่างอีเมล" });
  await thai.getByText("ยืนยันการจอง").waitFor();
  assert.match(await form.innerText(), /RESEND_API_KEY/);
  assert.equal(await form.locator("input[type=password]").count(), 0);
  await mode.click();
  assert.equal(
    await page.getByRole("option", { name: /Resend/ }).isDisabled(),
    true,
  );
  await page.keyboard.press("Escape");
  await form.getByLabel("ชื่อผู้ส่ง").fill("ทีมทัวร์");
  assert.match(await thai.innerText(), /ทีมทัวร์/);
  assert.equal(await submit.isDisabled(), true);
  if (out)
    await page.screenshot({
      path: out + "/email-th.png",
      fullPage: true,
      animations: "disabled",
    });

  await page.getByRole("button", { name: "EN", exact: true }).click();
  const english = form.getByRole("region", { name: "Email preview" });
  await english.getByText("Booking confirmed").waitFor();
  assert.match(await english.innerText(), /ทีมทัวร์/);
  await form.getByLabel("Reason for change").fill("Preview sender");
  await submit.click();
  assert.equal(saved.length, 0);
  await form.getByRole("button", { name: "Confirm publication" }).click();
  await form.getByText(/v1 · admin/).waitFor();
  assert.deepEqual(saved[0].value, { ...defaults, fromName: "ทีมทัวร์" });
  assert.equal(saved[0].confirmLive, false);

  production = true;
  await page.setViewportSize({ width: 360, height: 800 });
  await open("en");
  await mode.click();
  await page.getByRole("option", { name: /Resend/ }).click();
  assert.equal(
    await form.getByLabel("From address").inputValue(),
    "booking@company.test",
  );
  assert.equal(await form.getByLabel("From address").isEditable(), false);
  await form.getByLabel("Reply-to address").fill("outside@other.test");
  await form.getByLabel("Reason for change").fill("Mock deployment");
  assert.ok(await submit.isDisabled());
  await form.getByLabel("Reply-to address").fill("support@company.test");
  await submit.click();
  await form.getByText(/Allow real emails/).waitFor();
  assert.equal(saved.length, 1);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  if (out)
    await page.screenshot({
      path: out + "/email-en-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
  await submit.click();
  await form.getByText(/v2 · admin/).waitFor();
  assert.equal(saved[1].confirmLive, true);
  assert.equal(saved[1].value.deliveryMode, "LIVE");
  assert.deepEqual(errors, []);
  console.log(
    "Email settings preview, permissions, locale, mobile and mocked publication passed",
  );
} finally {
  await browser.close();
}
