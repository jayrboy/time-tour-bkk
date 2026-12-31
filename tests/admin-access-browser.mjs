import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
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
const output = process.env.UI_SNAPSHOTS;
if (output) mkdirSync(output, { recursive: true });

const mib = 1024 ** 2;
const storage = {
  database: "timetourbkk",
  dataBytes: 95 * mib,
  indexBytes: 33 * mib,
  limitBytes: 512 * mib,
  imageBytes: 24 * mib,
  reviewBytes: 2 * mib,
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
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const errors = [],
    writes = [];
  const probe = randomUUID();
  let signedIn = false;
  let login, session;
  let stats = storage,
    accounts;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (
      url.origin !== root.origin ||
      JSON.stringify([
        url.href,
        request.headers(),
        request.postData(),
      ]).includes(probe)
    ) {
      errors.push("Unexpected external request or database credentials sent");
      return route.abort();
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/admin" && request.method() === "POST") {
      const body = request.postDataJSON();
      switch (body.action) {
        case "login":
          signedIn = await login.promise;
          return signedIn
            ? route.fulfill({ json: { ok: true } })
            : route.fulfill({ status: 401, json: { error: "CREDENTIALS" } });
        case "session":
          if (signedIn && session) await session.promise;
          if (!signedIn)
            return route.fulfill({ status: 401, json: { error: "LOGIN" } });
          return route.fulfill({
            json: {
              user: { id: "admin", role: "admin" },
              canEdit: [],
              environment: "UAT",
            },
          });
        case "notices":
          return route.fulfill({ json: { items: [] } });
        case "storage":
          return route.fulfill({ json: stats });
        case "accounts":
          return route.fulfill({ json: { items: accounts } });
        case "createAccount":
        case "updateAccount":
        case "deleteAccount": {
          writes.push(body);
          const { id, displayName, role, enabled } = body;
          const record = { id, displayName, role, disabled: !enabled };
          if (body.action === "createAccount") accounts.push(record);
          if (body.action === "updateAccount")
            accounts = accounts.map((row) => (row.id === id ? record : row));
          if (body.action === "deleteAccount")
            accounts = accounts.filter((row) => row.id !== id);
          return route.fulfill({ json: { ok: true } });
        }
      }
    }
    errors.push("Unexpected API call " + url.pathname);
    return route.abort();
  });

  const panel = page.locator(".work");
  async function checkPasswordIcon(input, visible) {
    assert.equal(
      await input.getAttribute("type"),
      visible ? "text" : "password",
    );
    const icon = visible ? ".lucide-eye" : ".lucide-eye-off";
    assert.equal(
      await input
        .locator("..")
        .locator("button " + icon)
        .count(),
      1,
    );
  }
  const open = (area, lang) =>
    page.goto(new URL("/admin?area=" + area + "&lang=" + lang, root).href);
  for (const lang of ["th", "en"]) {
    await open("access", lang);
    const field = page.locator('input[name="password"]');
    await field.waitFor();
    await checkPasswordIcon(field, false);
    if (output)
      await page.screenshot({ path: join(output, "sign-in-" + lang + ".png") });
    await field.fill("test-value");
    await page
      .getByRole("button", {
        name: lang === "th" ? "แสดงรหัสผ่าน" : "Show password",
      })
      .click();
    await checkPasswordIcon(field, true);
    assert.equal(await field.inputValue(), "test-value");
    await page
      .getByRole("button", {
        name: lang === "th" ? "ซ่อนรหัสผ่าน" : "Hide password",
      })
      .press("Enter");
    await checkPasswordIcon(field, false);
    assert.equal(await field.inputValue(), "test-value");
    login = Promise.withResolvers();
    await page.locator('input[name="id"]').fill("admin");
    await field.press("Enter");
    const progress = page.getByText(
      lang === "th" ? "กำลังเข้าสู่ระบบ…" : "Signing in…",
    );
    await progress.waitFor();
    assert.equal(await field.isVisible(), false);
    login.resolve(false);
    await field.waitFor();
    assert.equal(await field.inputValue(), "");
    await page.locator('.MuiAlert-root').waitFor();
  }
  login = Promise.withResolvers();
  session = Promise.withResolvers();
  accounts = [];
  await page.locator('input[name="password"]').fill("test-value");
  await page.locator('.login button[type="submit"]').click();
  const sessionRequest = page.waitForRequest(
    (req) => req.url().endsWith("/api/admin") && req.postDataJSON().action === "session",
  );
  login.resolve(true);
  await sessionRequest;
  assert.ok(await page.getByText("Signing in…").isVisible());
  session.resolve();
  await panel.waitFor();
  async function checkLayout(name) {
    for (const [device, width] of [
      ["desktop", 1440],
      ["mobile", 360],
    ]) {
      await page.setViewportSize({ width, height: 950 });
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " overflows on " + device,
      );
      if (output)
        await page.screenshot({
          path: join(output, name + "-" + device + ".png"),
          animations: "disabled",
          fullPage: true,
        });
    }
  }

  for (const lang of ["th", "en"]) {
    const th = lang === "th";
    stats = storage;
    await open("storage", lang);
    const reload = panel.getByRole("button", {
      name: th ? "รีเฟรช" : "Refresh",
    });
    await panel.getByText("timetourbkk", { exact: true }).waitFor();
    const text = await panel.innerText();
    for (const expected of [
      "128 MiB / 512 MiB",
      "24 MiB / 64 MiB",
      "2 MiB / 16 MiB",
      "25%",
      "37.5%",
      "80%",
      "maxPoolSize",
      "minPoolSize",
      "maxConnecting",
      "waitQueueTimeoutMS",
      "maxIdleTimeMS",
      "5000 ms",
      "30000 ms",
    ])
      assert.ok(text.includes(expected), expected);
    await checkLayout("storage-" + lang);
    const configure = panel.getByRole("button", {
      name: th ? "ตั้งค่าการเชื่อมต่อ" : "Configure connection",
    });
    await configure.click();
    const connection = page.getByRole("dialog");
    await connection.waitFor();
    if (!th) {
      // Capture only dummy data in this page, leaving the system clipboard untouched.
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text) => {
          window.copiedUri = text;
        };
      });
      const input = (label) =>
        connection.getByLabel(label).and(page.locator("input"));
      const uri = input(/^MongoDB URI/);
      const copy = connection.getByRole("button", { name: "Copy URI" });
      const manual = connection.getByRole("tab", {
        name: "Username and password",
      });
      const host = "cluster0.example.mongodb.net";
      assert.equal(await uri.getAttribute("type"), "password");
      for (const value of [
        "https://example.org",
        `mongodb+srv://user:${probe}@${host}/other`,
      ]) {
        await uri.fill(value);
        assert.ok(await copy.isDisabled());
      }
      const link = `mongodb+srv://user:${probe}@${host}/?appName=TimeTour`;
      await uri.fill(link);
      await copy.click();
      assert.equal(await page.evaluate(() => window.copiedUri), link);
      assert.equal(await uri.getAttribute("type"), "password");
      await manual.click();
      const user = input(/^Username/);
      const pass = input(/^Password/);
      await checkPasswordIcon(pass, false);
      await connection.getByRole("button", { name: "Show value" }).click();
      await checkPasswordIcon(pass, true);
      await connection.getByRole("button", { name: "Hide value" }).click();
      await checkPasswordIcon(pass, false);
      await input(/^Cluster host/).fill(host);
      await user.fill(probe + "@tour");
      await pass.fill(probe + ":/@?#");
      await copy.click();
      const copied = new URL(await page.evaluate(() => window.copiedUri));
      assert.equal(copied.protocol, "mongodb+srv:");
      assert.equal(copied.host, host);
      assert.equal(copied.username, probe + "%40tour");
      assert.equal(copied.password, probe + "%3A%2F%40%3F%23");
      assert.equal(copied.pathname, "/timetourbkk");
      await connection.evaluate((el, id) => {
        if (
          el.scrollWidth > el.clientWidth + 1 ||
          document.documentElement.scrollWidth > innerWidth
        )
          throw Error("Connection dialog exceeds phone width");
        const state = [
          localStorage,
          sessionStorage,
          document.cookie,
          location.href,
        ];
        if (JSON.stringify(state).includes(id))
          throw Error("Database credentials persisted in browser");
      }, probe);
      await page.keyboard.press("Escape");
      await connection.waitFor({ state: "hidden" });
      await configure.click();
      assert.equal(await uri.inputValue(), "");
      await manual.click();
      assert.equal(await user.inputValue(), "");
      assert.equal(await pass.inputValue(), "");
    }
    await page.keyboard.press("Escape");
    await connection.waitFor({ state: "hidden" });
    stats = { ...storage, dataBytes: null, indexBytes: null };
    await reload.click();
    await panel.getByRole("alert").filter({ hasText: "dbStats" }).waitFor();
    assert.equal(await panel.getByRole("progressbar").count(), 2);
    stats = { ...storage, imageBytes: storage.imageLimitBytes };
    await reload.click();
    await panel.getByText("64 MiB / 64 MiB", { exact: true }).waitFor();
    assert.match(
      await panel.getByRole("alert").innerText(),
      th ? /พักการอัปโหลด/ : /Uploads are paused/,
    );

    accounts = [
      { id: "admin", role: "admin" },
      { id: "staff", role: "staff" },
      { id: "staff2", displayName: "Tour Desk", role: "staff", disabled: !th },
      { id: "developer", role: "developer" },
      { id: "viewer", role: "viewer" },
    ];
    await open("access", lang);
    const table = panel.locator("table");
    const rows = table.locator("tbody tr");
    const row = rows.filter({ hasText: "staff2" });
    await row.waitFor();
    assert.equal(await rows.count(), accounts.length);
    const locked = rows.filter({ hasNot: page.locator("button") });
    assert.equal(await locked.count(), 1);
    assert.match(await locked.innerText(), /admin/);
    assert.equal(await locked.locator("input,button").count(), 0);
    assert.equal(await table.locator("select,input").count(), 0);
    assert.match(await row.innerText(), /Tour Desk/);
    assert.equal(await row.getByRole("button").count(), 2);
    await checkLayout("access-" + lang);
    const dialog = page.getByRole("dialog");
    const field = (name) => dialog.locator('input[name="' + name + '"]');
    const role = dialog.locator('select[name="role"]');
    const enabled = field("enabled");
    const button = (scope, name) =>
      scope.getByRole("button", { name, exact: true });
    const show = async (scope, label) => {
      await button(scope, label).click();
      await dialog.waitFor();
    };
    let before = writes.length;
    async function submit(label, expected) {
      assert.equal(writes.length, before, "No changes before confirmation");
      const response = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/admin") &&
          r.request().postDataJSON()?.action === expected.action,
      );
      await button(dialog, label).click();
      await response;
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(writes.slice(before), [expected]);
      before++;
    }
    const password = "Ab1!" + randomUUID();
    const newUser = {
      id: "guide03",
      displayName: th ? "ทีมทัวร์ 3" : "Guide Three",
      role: "staff",
      enabled: true,
    };
    await show(panel, th ? "เพิ่มบัญชี" : "Add account");
    const isRequired = (input) => input.evaluate((el) => el.required);
    for (const input of [
      role,
      field("id"),
      field("password"),
      field("confirmPassword"),
    ])
      assert.ok(await isRequired(input));
    assert.equal(await isRequired(field("displayName")), false);
    await field("id").fill(newUser.id);
    await field("displayName").fill(newUser.displayName);
    await role.selectOption(newUser.role);
    await enabled.setChecked(true);
    await checkLayout("access-create-" + lang);
    // Exercise the Thai dialogs on mobile and the English dialogs on desktop.
    if (!th) await page.setViewportSize({ width: 1440, height: 950 });
    for (const name of ["password", "confirmPassword"]) {
      const input = field(name);
      await checkPasswordIcon(input, false);
      await input.fill(password);
      const eye = input
        .locator("xpath=ancestor::*[.//button][1]")
        .getByRole("button")
        .first();
      await eye.click();
      await checkPasswordIcon(input, true);
      await eye.click();
      await checkPasswordIcon(input, false);
      assert.equal(await input.inputValue(), password);
    }
    await submit(th ? "สร้างบัญชี" : "Create account", {
      action: "createAccount",
      ...newUser,
      password,
    });
    const added = rows.filter({ hasText: newUser.id });
    await added.waitFor();
    assert.match(await added.innerText(), new RegExp(newUser.displayName));
    await show(row, th ? "แก้ไข staff2" : "Edit staff2");
    assert.equal(await field("id").inputValue(), "staff2");
    assert.equal(await field("id").isEditable(), false);
    assert.equal(await field("displayName").inputValue(), "Tour Desk");
    assert.equal(await role.inputValue(), "staff");
    assert.equal(await enabled.isChecked(), th);
    assert.equal(await field("password").inputValue(), "");
    assert.equal(await field("confirmPassword").inputValue(), "");
    assert.equal(await isRequired(field("id")), false);
    assert.equal(await isRequired(field("password")), false);
    await field("confirmPassword").fill(password);
    assert.ok(await isRequired(field("password")));
    await field("confirmPassword").fill("");
    assert.equal(await isRequired(field("password")), false);
    const update = {
      id: "staff2",
      displayName: th ? "ทีมจอง" : "Reservations",
      role: "viewer",
      enabled: !th,
    };
    await field("displayName").fill(update.displayName);
    await role.selectOption(update.role);
    await enabled.setChecked(update.enabled);
    await submit(th ? "บันทึกและออกจากระบบ" : "Save and sign out", {
      action: "updateAccount",
      ...update,
    });
    assert.match(await row.innerText(), new RegExp(update.displayName));
    await show(added, th ? "ลบ guide03" : "Delete guide03");
    await submit(th ? "ลบบัญชี" : "Delete account", {
      action: "deleteAccount",
      id: newUser.id,
    });
    await added.waitFor({ state: "detached" });
    assert.equal(await rows.count(), 5);
    assert.equal(writes.length, before);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Storage, local MongoDB URI preparation, refresh, warnings, password visibility, protected access and account CRUD passed.",
  );
} finally {
  await browser.close();
}
