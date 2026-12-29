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
const url = new URL("/admin?area=audit&lang=en", root).href;
const requestId = "27522088-a286-4dd4-a2dc-126064c6164a";
const failed = {
  _id: "3",
  actor: "tour-admin",
  action: "master.pickups.import",
  createdAt: "2026-11-20T09:31:00Z",
  source: "server",
  requestId,
  outcome: "failed",
  code: "INVALID",
  count: 3,
};
const started = {
  ...failed,
  _id: "1",
  source: "browser",
  code: undefined,
  outcome: "started",
  createdAt: "2026-11-20T09:29:00Z",
};
const completed = {
  _id: "2",
  actor: "travel-desk",
  action: "customers.xlsx",
  createdAt: "2026-11-20T09:30:00Z",
  source: "browser",
  outcome: "completed",
  count: 12,
};
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      target = new URL(req.url());
    if (target.origin !== root.origin) return route.abort();
    if (!target.pathname.startsWith("/api/")) return route.continue();
    if (
      target.pathname === "/api/admin" &&
      !target.search &&
      req.method() === "POST"
    ) {
      const { action, page, search, outcome } = req.postDataJSON();
      const reply = (json) => route.fulfill({ json });
      if (action === "session")
        return reply({
          user: { id: "admin", role: "admin" },
          canEdit: [],
          environment: "UAT",
        });
      if (action === "notices") return reply({ items: [] });
      if (action === "audit") {
        const rows = [failed, completed, started].filter(
          (row) =>
            (!search || [row.actor, row.requestId].includes(search)) &&
            (!outcome || row.outcome === outcome),
        );
        return reply({
          items: rows.slice(2 * (page - 1), 2 * page),
          page,
          more: rows.length > 2 * page,
        });
      }
    }
    errors.push("Unexpected API call");
    return route.abort();
  });
  const panel = page.locator(".work");
  const field = (name) => panel.locator(`input[name="${name}"]`);
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const run = async (name, query = {}) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/admin") &&
          res.request().postDataJSON().action === "audit",
      ),
      button(name).click(),
    ]);
    assert.deepEqual(response.request().postDataJSON(), {
      action: "audit",
      page: 1,
      ...query,
    });
    assert.equal(page.url(), url);
  };
  const layout = async (size) => {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (out)
      await page.screenshot({
        path: out + "/audit-" + size + ".png",
        fullPage: true,
        animations: "disabled",
      });
  };
  await page.goto(url);
  const table = panel.getByRole("table", { name: "Activity log" });
  await table.getByText(completed.actor).waitFor();
  await layout("desktop");
  await run("Next page", { page: 2 });
  await table.getByText("Started").waitFor();
  await run("Previous page");
  await table.getByText(completed.actor).waitFor();
  await page.setViewportSize({ width: 360, height: 800 });
  await layout("mobile");
  const dates = { from: "2026-11-01", to: "2026-11-30" };
  await field("search").fill(failed.actor);
  for (const [name, date] of Object.entries(dates))
    await field(name).fill(date);
  const status = panel.getByRole("combobox", { name: /^Status/ });
  await status.click();
  await page.getByRole("option", { name: "Failed" }).click();
  const query = { search: failed.actor, outcome: "failed", ...dates };
  await run("Apply filters", query);
  await run("Refresh", query);
  await run("Show request " + requestId, { search: requestId });
  await panel.getByText("Started", { exact: true }).waitFor();
  assert.equal(await field("search").inputValue(), requestId);
  for (const name of Object.keys(dates))
    assert.equal(await field(name).inputValue(), "");
  assert.match(await status.innerText(), /All statuses/);
  await field("search").fill("absent");
  await run("Apply filters", { search: "absent" });
  await panel.getByText(/No matching events/).waitFor();
  await run("Reset");
  await panel.getByText(completed.actor).waitFor();
  assert.equal(await field("search").inputValue(), "");
  assert.deepEqual(errors, []);
  console.log(
    "Audit pagination, filters, request tracking and mobile layout passed.",
  );
} finally {
  await browser.close();
}
