import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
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
const url = new URL("/admin?area=inbox&lang=en", root).href;
const time = "2026-12-29T03:00:00Z";
const question = "Can we change the pickup location for our Ayutthaya tour?";
const messages = [
  { id: "1", by: "guest", text: question, time, visible: true },
  {
    id: "2",
    by: "staff",
    name: "Alex",
    text: "Of course. Which hotel?",
    time,
    visible: true,
  },
];
const room = {
  id: "ABC123",
  lang: 0,
  status: "HUMAN",
  version: 3,
  team: "supervisor",
  mine: true,
  assignee: "admin",
  context: "Ayutthaya Heritage Tour",
  updatedAt: time,
  messages: [],
};
const waiting = {
  id: "DEF456",
  lang: 1,
  status: "WAITING",
  version: 1,
  team: "tour-support",
  updatedAt: time,
  messages: [],
};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 940 },
  });
  page.setDefaultTimeout(10000);
  let role = "staff";
  const errors = [],
    transfers = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      target = new URL(req.url());
    if (target.origin !== root.origin) return route.abort();
    if (!target.pathname.startsWith("/api/")) return route.continue();
    const reply = (json) => route.fulfill({ json });
    if (target.pathname === "/api/admin") {
      const { action } = req.postDataJSON();
      if (action === "session")
        return reply({
          user: { id: role, role },
          environment: "UAT",
          canEdit: [],
        });
      if (action === "notices") return reply({ items: [] });
    }
    if (target.pathname === "/api/chat") {
      if (req.method() === "GET" && target.searchParams.get("staff") === "1") {
        const selected = target.searchParams.get("room") === room.id;
        const admin = role === "admin";
        const rooms = admin
          ? [selected ? { ...room, messages } : room, waiting]
          : [];
        return reply({ chat: true, admin, rooms });
      }
      if (req.method() === "POST" && req.postDataJSON().op === "transfer") {
        transfers.push(req.postDataJSON());
        return reply({ ok: true });
      }
    }
    errors.push("Unexpected API call " + target.pathname);
    return route.abort();
  });
  const panel = page.locator(".work");
  const select = async (name, value) => {
    await panel.getByRole("combobox", { name }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
    await page.getByRole("listbox").waitFor({ state: "hidden" });
  };
  const checkLayout = async (name) => {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name,
    );
    if (out && name)
      await page.screenshot({
        path: out + "/chat-" + name + ".png",
        fullPage: true,
        animations: "disabled",
      });
  };
  await page.goto(url);
  await panel.getByText(/queue is empty/i).waitFor();
  assert.equal(await panel.getByRole("combobox").count(), 1);
  await checkLayout("empty");

  role = "admin";
  await page.goto(url);
  const assigned = panel.getByRole("button", { name: /ABC123/ });
  const pending = panel.getByRole("button", { name: /DEF456/ });
  await assigned.waitFor();
  await select(/^Team\b/, "Tour support");
  assert.ok(await pending.isVisible());
  assert.ok(await assigned.isHidden());
  await select(/^Status\b/, "Assigned to me");
  await panel.getByText("No matching chats").waitFor();
  await select(/^Team\b/, "All teams");
  assert.ok(await pending.isHidden());
  await assigned.click();
  const log = panel.getByRole("log");
  await log.getByText(question).waitFor();
  await checkLayout("desktop");
  await page.setViewportSize({ width: 360, height: 800 });
  await checkLayout("mobile");

  await panel.getByRole("button", { name: "Transfer", exact: true }).click();
  const confirm = panel.getByRole("button", { name: "Confirm transfer" });
  assert.ok(await confirm.isDisabled());
  await select(/^Destination team\b/, "Tour support");
  const reason = "Update hotel pickup";
  await panel.getByRole("textbox", { name: "Transfer reason" }).fill(reason);
  const field = await panel
    .getByRole("textbox", { name: "Transfer reason" })
    .boundingBox();
  const button = await confirm.boundingBox();
  assert.ok(button.y >= field.y + field.height);
  await checkLayout("transfer-mobile");
  await confirm.click();
  await log.waitFor({ state: "hidden" });
  assert.equal(transfers.length, 1);
  const { key, ...payload } = transfers[0];
  assert.ok(key);
  assert.deepEqual(payload, {
    op: "transfer",
    room: room.id,
    version: room.version,
    team: "tour-support",
    reason,
  });
  assert.deepEqual(errors, []);
  console.log("Staff inbox, admin filters, mobile layout and transfer passed.");
} finally {
  await browser.close();
}
