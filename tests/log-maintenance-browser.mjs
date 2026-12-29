import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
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
const out = process.env.UI_SNAPSHOTS;
if (out) mkdirSync(out, { recursive: true });
const mib = 1024 ** 2;
const storage = {
  database: "test_logs",
  dataBytes: mib,
  indexBytes: mib,
  limitBytes: 512 * mib,
  imageBytes: 0,
  reviewBytes: 0,
  reviewLimitBytes: 16 * mib,
  imageLimitBytes: 64 * mib,
  minPoolSize: 0,
  maxPoolSize: 3,
  maxConnecting: 1,
  waitQueueTimeoutMS: 5000,
  maxIdleTimeMS: 30000,
};

const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const lang of ["en", "th"]) {
    const mobile = lang === "th";
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: mobile ? 360 : 1280, height: 800 },
      timezoneId: "UTC",
    });
    page.setDefaultTimeout(10000);
    // Already June 2 in Bangkok, even though the browser is still on June 1.
    await page.clock.setFixedTime(new Date("2026-06-01T17:30:00Z"));
    const errors = [],
      calls = [];
    const kind = mobile ? "email" : "audit";
    const content = JSON.stringify({
      kind,
      records: [{ action: "ทดสอบ", id: 1 }],
    });
    const preview = { total: 2, count: 1, bytes: Buffer.byteLength(content) };
    const filename = "TimeTourBKK-" + kind + "-20260304.json";
    const token = "mock-backup-token";
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== root.origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/admin" && req.method() === "POST") {
        const body = req.postDataJSON();
        const reply = (json, status = 200) => route.fulfill({ json, status });
        switch (body.action) {
          case "session":
            return reply({
              user: { id: "admin", role: "admin" },
              canEdit: [],
              environment: "UAT",
            });
          case "notices":
            return reply({ items: [] });
          case "storage":
            return reply(storage);
          case "logPreview":
            calls.push(body);
            return reply(preview);
          case "logBackup":
            calls.push(body);
            return reply({ ...preview, content, filename, token });
          case "logClear":
            calls.push(body);
            return mobile
              ? reply({ deleted: 1, remaining: 1 })
              : reply({ error: "STALE" }, 409);
        }
      }
      errors.push("Unexpected API request " + url.pathname);
      return route.abort();
    });

    await page.goto(new URL("/admin?area=storage&lang=" + lang, root).href);
    await page.getByTestId("log-open").click();
    const dialog = page.getByRole("dialog");
    const item = (id) => dialog.getByTestId("log-" + id);
    const date = dialog.locator('input[type="date"]');
    assert.equal(await date.inputValue(), "2026-03-04");
    assert.equal(await date.getAttribute("max"), "2026-06-02");
    if (mobile) await dialog.locator("select").selectOption("email");
    assert.deepEqual(calls, []);

    const prepare = async () => {
      const filter = { kind, before: await date.inputValue() };
      await item("preview").click();
      await item("summary").waitFor();
      assert.equal(await item("summary").getByRole("columnheader").count(), 3);
      assert.ok(await date.evaluate((el) => el.required));
      assert.deepEqual(calls.at(-1), { action: "logPreview", ...filter });
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        item("backup").click(),
      ]);
      assert.deepEqual(calls.at(-1), { action: "logBackup", ...filter });
      assert.equal(download.suggestedFilename(), filename);
      const buffer = readFileSync(await download.path());
      assert.equal(buffer.toString("utf8"), content);
      const file = { name: filename, mimeType: "application/json", buffer };
      await item("clear").waitFor();
      assert.ok(await item("clear").isDisabled());

      // The same name and byte count are insufficient if the file differs.
      const edited = Buffer.from(content.replace('"id":1', '"id":2'));
      await item("file").setInputFiles({ ...file, buffer: edited });
      await item("error").waitFor();
      assert.ok(await item("confirm").isDisabled());
      assert.ok(await item("clear").isDisabled());
      await item("file").setInputFiles(file);
      await item("verified").waitFor();
      assert.ok(await item("confirm").evaluate((el) => el.required));
      assert.equal(await item("confirm").inputValue(), "");
      await item("confirm").fill("CLEA");
      assert.ok(await item("clear").isDisabled());
      await item("confirm").fill("CLEAR");
      assert.ok(await item("clear").isEnabled());
      assert.equal(calls.filter((c) => c.action === "logClear").length, 0);
      return {
        ...filter,
        token,
        checksum: createHash("sha256").update(buffer).digest("hex"),
        confirm: "CLEAR",
      };
    };
    if (!mobile) {
      await prepare();
      await date.fill("2026-03-01");
      await item("verified").waitFor({ state: "hidden" });
      assert.equal(await item("clear").count(), 0);
    }
    const payload = await prepare();
    assert.ok(
      await dialog.evaluate(
        (el) =>
          el.getBoundingClientRect().right <= window.innerWidth &&
          [el, ...el.querySelectorAll(".MuiDialogContent-root")].every(
            (node) => node.scrollWidth <= node.clientWidth + 1,
          ),
      ),
    );
    if (out)
      await page.screenshot({
        path: out + "/logs-" + lang + ".png",
        animations: "disabled",
      });
    await item("clear").click();
    await item(mobile ? "success" : "error").waitFor();
    assert.deepEqual(
      calls.filter((c) => c.action === "logClear"),
      [{ action: "logClear", ...payload }],
    );
    assert.equal(await item("clear").count(), 0);
    if (mobile)
      assert.match(
        await item("success").innerText(),
        /ล้างแล้ว 1 รายการ.*เหลืออีก 1 รายการ/,
      );
    else assert.match(await item("error").innerText(), /expired|changed/i);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "Log download, local file check, date reset, confirmation, stale backup and Thai mobile layout passed.",
  );
} finally {
  await browser.close();
}
