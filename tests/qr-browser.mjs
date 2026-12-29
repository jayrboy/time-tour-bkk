import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import QRCode from "qrcode";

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
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ locale: "th-TH" });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== root.origin) {
      errors.push("Unexpected external request");
      return route.abort();
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const action = request.postDataJSON()?.action;
    if (url.pathname === "/api/admin") {
      if (action === "session")
        return route.fulfill({
          json: {
            user: { id: "admin", role: "admin" },
            canEdit: [],
            environment: "UAT",
          },
        });
      if (action === "notices") return route.fulfill({ json: { items: [] } });
    }
    errors.push("Unexpected API action " + action);
    return route.abort();
  });

  await page.goto(new URL("/admin?area=qr-codes&lang=th", root).href);
  const field = page.locator('.work input[type="url"]');
  const preview = page.getByRole("img", { name: /QR/i });
  const downloads = page.locator(".work a[download]");
  await field.waitFor();
  assert.equal(await page.locator(".work input").count(), 1);
  assert.equal(await downloads.count(), 0);
  const target = "https://example.org/tours?car=1&lang=th#pickup";
  await field.fill(target);
  await preview.waitFor();
  assert.equal(await downloads.count(), 2);
  for (const [name, width] of [
    ["desktop", 1440],
    ["mobile", 360],
  ]) {
    await page.setViewportSize({ width, height: 950 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (out)
      await page.screenshot({
        path: out + "/qr-" + name + ".png",
        animations: "disabled",
        fullPage: true,
      });
  }

  async function download(ext) {
    const ready = page.waitForEvent("download");
    await page.locator(`a[download$=".${ext}"]`).click();
    return readFileSync(await (await ready).path());
  }
  const svg = (await download("svg")).toString();
  const expected = await QRCode.toString(target, { type: "svg" });
  assert.deepEqual(svg.match(/<path[^>]+>/g), expected.match(/<path[^>]+>/g));

  // Compare the centre of each module. Browser and Node PNG encoders differ.
  const png = await download("png");
  const { size, data } = QRCode.create(target).modules;
  const pixels = await page.evaluate(
    async ({ bytes, size }) => {
      const image = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: "image/png" }),
      );
      if (image.width !== 1024 || image.height !== 1024)
        throw Error("Expected a 1024px square PNG");
      const ctx = new OffscreenCanvas(1024, 1024).getContext("2d");
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, 1024, 1024).data;
      const center = (i) => Math.floor(((i + 4.5) * 1024) / (size + 8));
      return Array.from({ length: size * size }, (_, i) => {
        const offset = center(Math.floor(i / size)) * 1024 + center(i % size);
        return Number(rgba[offset * 4] < 128);
      });
    },
    { bytes: [...png], size },
  );
  assert.deepEqual(pixels, [...data]);

  const updated = "https://example.org/tours?car=2&lang=th#จุดรับ";
  await field.fill("  " + updated + "  ");
  await preview.waitFor();
  const secondSvg = (await download("svg")).toString();
  assert.equal(secondSvg, await QRCode.toString(updated, { type: "svg" }));

  for (const invalid of [
    "javascript:alert(1)",
    "https://user:secret@example.org/",
    "https://",
    "https://example.org/" + "a".repeat(3000),
    "",
  ]) {
    await field.fill(invalid);
    await preview.waitFor({ state: "hidden" });
    if (invalid.length > 3000) await page.getByRole("alert").waitFor();
    assert.equal(await downloads.count(), 0);
    await field.fill("http://example.org/return");
    await preview.waitFor();
  }
  await page.getByRole("button", { name: "ล้าง URL" }).click();
  assert.equal(await field.inputValue(), "");
  assert.equal(await downloads.count(), 0);
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.getByRole("textbox", { name: "Destination URL" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "QR preview, desktop/mobile, PNG/SVG payloads and stale link removal passed",
  );
} finally {
  await browser.close();
}
