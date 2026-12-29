import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import {
  PageSizes,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
} from "pdf-lib";
import { chromium } from "playwright-core";
import QRCode from "qrcode";

async function checkPoster(bytes, target) {
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  const sheet = pdf.getPage(0);
  const [width, height] = PageSizes.A4;
  assert.ok(Math.abs(sheet.getWidth() - width) < 1, "Expected A4 width");
  assert.ok(Math.abs(sheet.getHeight() - height) < 1, "Expected A4 height");
  assert.equal(sheet.getRotation().angle % 180, 0);

  const annotations = sheet.node.Annots();
  assert.ok(annotations, "Expected a clickable link on the poster");
  let links = 0;
  for (let i = 0; i < annotations.size(); i++) {
    const annotation = annotations.lookup(i, PDFDict);
    if (annotation.lookup(PDFName.of("Subtype")) !== PDFName.of("Link"))
      continue;
    const action = annotation.lookup(PDFName.of("A"), PDFDict);
    assert.equal(action.lookup(PDFName.of("S")), PDFName.of("URI"));
    const uri = action.lookup(PDFName.of("URI"), PDFString, PDFHexString);
    assert.equal(uri.decodeText(), new URL(target).href);
    links++;
  }
  assert.ok(links > 0, "Expected a PDF Link annotation");
}

async function checkPreview(preview, target) {
  // Compare the centre of each module. Browser and Node PNG encoders differ.
  const { size, data } = QRCode.create(target).modules;
  const pixels = await preview.evaluate(async (image, size) => {
    await image.decode();
    if (
      !image.src.startsWith("data:image/png;") ||
      image.naturalWidth !== 1024 ||
      image.naturalHeight !== 1024
    )
      throw Error("Expected a 1024px square PNG preview");
    const ctx = new OffscreenCanvas(1024, 1024).getContext("2d");
    ctx.drawImage(image, 0, 0);
    const rgba = ctx.getImageData(0, 0, 1024, 1024).data;
    const center = (i) => Math.floor(((i + 4.5) * 1024) / (size + 8));
    return Array.from({ length: size * size }, (_, i) => {
      const offset = center(Math.floor(i / size)) * 1024 + center(i % size);
      return Number(rgba[offset * 4] < 128);
    });
  }, size);
  assert.deepEqual(pixels, [...data]);
}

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
  const session = Promise.withResolvers();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== root.origin) {
      errors.push("Unexpected external request");
      return route.abort();
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const action = request.postDataJSON()?.action;
    if (url.pathname === "/api/admin") {
      if (action === "session") {
        await session.promise;
        return route.fulfill({
          json: {
            user: { id: "admin", role: "admin" },
            canEdit: [],
            environment: "UAT",
          },
        });
      }
      if (action === "notices") return route.fulfill({ json: { items: [] } });
    }
    errors.push("Unexpected API action " + action);
    return route.abort();
  });

  await page.goto(new URL("/admin?area=qr-codes&lang=th", root).href);
  const header = page.locator(".desk-top");
  const spinner = page.getByRole("progressbar");
  await spinner.waitFor();
  for (const [width, height] of [
    [360, 800],
    [1904, 980],
  ]) {
    await page.setViewportSize({ width, height });
    const top = await header.boundingBox();
    const ring = await spinner.boundingBox();
    assert.ok(Math.abs(ring.x + ring.width / 2 - width / 2) < 1);
    assert.ok(
      Math.abs(ring.y + ring.height / 2 - (top.height + height) / 2) < 1,
    );
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
      "Loading must fit the viewport",
    );
  }
  if (out) await page.screenshot({ path: out + "/loading-th.png" });
  session.resolve();
  const field = page.locator('.work input[type="url"]');
  const preview = page.locator(".work").getByRole("img", { name: /QR/i });
  const downloads = page.locator(".work a[download]");

  async function verifyPoster(input) {
    await preview.waitFor();
    await downloads.first().waitFor();
    assert.equal(await downloads.count(), 1);
    const pdf = page.locator('.work a[download$=".pdf"]');
    assert.match(await pdf.getAttribute("href"), /^blob:/);
    await checkPreview(preview, input.trim());
    const ready = page.waitForEvent("download");
    await pdf.click();
    const file = await ready;
    await checkPoster(readFileSync(await file.path()), input);
    return file;
  }

  await field.waitFor();
  const homepage = "https://time-tour-bkk.vercel.app/";
  assert.equal(await field.inputValue(), homepage);
  const sample = await verifyPoster(homepage);
  if (process.env.QR_SAMPLE_PDF) await sample.saveAs(process.env.QR_SAMPLE_PDF);
  const sidebar = page.locator(".admin-navigation");
  const rail = await sidebar.boundingBox();
  const title = await page.locator(".work h1").boundingBox();
  assert.equal(rail.x, 0);
  assert.equal(rail.y, (await header.boundingBox()).height);
  assert.ok(title.x > rail.width && title.x - rail.width <= 80);
  if (out) await page.screenshot({ path: out + "/sidebar-th.png" });

  await page.setViewportSize({ width: 1440, height: 540 });
  await page.evaluate(() => window.scrollTo(0, 120));
  assert.ok(await page.evaluate(() => scrollY > 0));
  assert.equal((await header.boundingBox()).y, 0);
  assert.equal(
    (await sidebar.boundingBox()).y,
    (await header.boundingBox()).height,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.equal(await page.locator(".work input").count(), 1);
  assert.equal(await downloads.count(), 1);
  const target = "https://example.org/tours?car=1&lang=th#pickup";
  await field.fill(target);
  await verifyPoster(target);
  for (const [name, width] of [
    ["desktop", 1440],
    ["mobile", 360],
  ]) {
    await page.setViewportSize({ width, height: 950 });
    assert.equal(await sidebar.locator("nav").isVisible(), name === "desktop");
    assert.equal(
      await sidebar.locator(".admin-menu-toggle").isVisible(),
      name === "mobile",
    );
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

  const updated = "https://example.org/tours?car=2&lang=th#จุดรับ";
  await field.fill("  " + updated + "  ");
  await verifyPoster(updated);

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
    "Admin loading, sidebar, automatic homepage QR, edited previews, A4 PDFs and stale link removal passed",
  );
} finally {
  await browser.close();
}
