import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ timezoneId: "America/New_York" });
  page.setDefaultTimeout(12000);
  const errors = [],
    published = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const { action, value } = req.postDataJSON() ?? {};
    if (url.pathname === "/api/admin") {
      if (action === "session")
        return route.fulfill({
          json: {
            user: { id: "admin", role: "admin" },
            canEdit: [],
            environment: "UAT",
          },
        });
      if (action === "news" || action === "notices")
        return route.fulfill({ json: { items: [] } });
      if (action === "announce") {
        published.push(value);
        return route.fulfill({ json: { ok: true } });
      }
    }
    errors.push("Unexpected API action " + action);
    return route.abort();
  });
  await page.goto(new URL("/admin?area=announcements&lang=th", root).href);
  const form = page.locator(".work form");
  const preview = form.getByRole("region", { name: "ตัวอย่างข่าว" });
  await preview.waitFor();
  const headline = ["New pickup", "จุดรับใหม่"];
  const body = ["Meet at gate 1.\nBring <tickets>.", "พบกันที่ทางออก 1"];
  for (const [i, locale] of ["en", "th"].entries()) {
    await form.locator("input[name=headline]").nth(i).fill(headline[i]);
    await form.locator("textarea[name=body]").nth(i).fill(body[i]);
    const card = preview.locator(`article[lang="${locale}"]`);
    assert.equal(await card.locator("strong").textContent(), headline[i]);
    assert.equal(await card.locator("p").textContent(), body[i]);
  }
  const announce = form.locator('button[type="submit"]');
  assert.ok(await announce.isDisabled());
  await form.locator('input[value="staff"]').check();
  assert.ok(await announce.isEnabled());
  await form.locator('input[name="pin"]').check();
  const times = form.locator('input[type="datetime-local"]');
  await times.first().fill("2030-04-02T14:15");
  await times.last().fill("2030-04-02T17:30");
  assert.match(await preview.innerText(), /staff/);
  assert.match(await preview.innerText(), /ปักหมุด/);
  await page.getByRole("button", { name: "EN", exact: true }).click();
  const english = form.getByRole("region", { name: "Announcement preview" });
  assert.match(await english.innerText(), /14:15[\s\S]*17:30/);
  assert.match(await english.innerText(), /จุดรับใหม่/);
  await page.setViewportSize({ width: 360, height: 820 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(published, []);
  await form.locator('button[type="submit"]').click();
  await english
    .getByText("New pickup", { exact: true })
    .waitFor({ state: "hidden" });
  assert.deepEqual(published, [
    {
      headline,
      body,
      roles: ["staff"],
      pinned: true,
      startsAt: "2030-04-02T07:15:00.000Z",
      expiresAt: "2030-04-02T10:30:00.000Z",
    },
  ]);
  assert.doesNotMatch(await english.innerText(), /staff|จุดรับใหม่|14:15/);
  assert.deepEqual(errors, []);
  console.log(
    "Bilingual announcement preview, recipients, schedule and publish reset passed",
  );
} finally {
  await browser.close();
}
