import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const url = new URL("/admin?area=customers&lang=en", root).href;
const email = "alex.traveller@example.test";
const alex = {
  name: "Alex Traveller",
  email,
  phone: "0810000000",
  locale: "en-GB",
  firstBookedAt: "2026-02-04T01:00:00Z",
  lastBookedAt: "2026-11-18T09:00:00Z",
  confirmed: 2,
  cancelled: 1,
  passengers: 4,
  value: 9000,
};
const bo = {
  ...alex,
  name: "Bo Smith",
  email: "bo@example.test",
  confirmed: 1,
  cancelled: 0,
  passengers: 2,
  value: 4500,
};
const tourName = ["Riverside trip", "เที่ยวริมแม่น้ำ"];
const visits = ["2026-11-18", "2026-11-02", "2026-02-04"].map((date, i) => ({
  ref: "TTB-TRIP-00" + i,
  createdAt: date + "T09:00:00Z",
  date,
  days: 1,
  trip: 0,
  tourName,
  planName: ["Garden route", "เส้นทางชมสวน"],
  count: 2,
  children: 1,
  channel: i ? "ADMIN" : "WEB",
  status: i === 2 ? "CANCELLED" : "CONFIRMED",
  total: 4500,
}));
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const errors = [],
    calls = [];
  let role = "staff";
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request(),
      target = new URL(req.url());
    if (target.origin !== root.origin) return route.abort();
    if (!target.pathname.startsWith("/api/")) return route.continue();
    if (
      target.pathname === "/api/admin" &&
      req.method() === "POST" &&
      !target.search
    ) {
      const body = req.postDataJSON();
      const reply = (json) => route.fulfill({ json });
      if (body.action === "session")
        return reply({
          user: { id: role, role },
          environment: "UAT",
          canEdit: [],
        });
      if (body.action === "notices") return reply({ items: [] });
      calls.push(body);
      if (role === "admin" && body.action === "customers") {
        const filtered = !!body.search;
        const item = filtered
          ? { ...alex, cancelled: 0, firstBookedAt: visits[1].createdAt }
          : body.page === 2
            ? bo
            : alex;
        const confirmed = filtered ? 2 : 3;
        return reply({
          items: [item],
          page: body.page,
          pageSize: 1,
          summary: {
            customers: filtered ? 1 : 2,
            repeat: 1,
            confirmed,
            cancelled: filtered ? 0 : 1,
            passengers: confirmed * 2,
            value: confirmed * 4500,
            web: 1,
            admin: confirmed - 1,
            popular: [{ trip: 0, name: tourName, bookings: confirmed }],
          },
        });
      }
      if (role === "admin" && body.action === "customerHistory")
        return reply({
          items: visits.slice((body.page - 1) * 2, body.page * 2),
          page: body.page,
          pageSize: 2,
          total: visits.length,
        });
    }
    errors.push("Unexpected API call " + target.pathname);
    return route.abort();
  });
  const panel = page.locator(".work");
  const button = (scope, name) =>
    scope.getByRole("button", { name, exact: true });
  const history = button(panel, "Booking history for " + email);
  const field = (name) => panel.locator('input[name="' + name + '"]');
  const aside = page.locator("aside");
  const menu = aside.getByRole("navigation", { name: "Admin menu" });
  const headings = menu.getByRole("heading", { level: 2 });
  const currentPage = async (name) => {
    assert.equal(await menu.locator('button[aria-current="page"]').count(), 1);
    assert.equal(await button(menu, name).getAttribute("aria-current"), "page");
  };
  const layout = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Customer page exceeds phone width",
    );

  for (role of ["staff", "viewer", "developer"]) {
    await page.goto(url);
    await panel.getByText("No notifications yet.").waitFor();
    await currentPage("Notifications");
    assert.deepEqual(
      await headings.allTextContents(),
      role === "staff" ? ["Daily work"] : ["Daily work", "System & access"],
    );
    assert.equal(
      await menu.getByRole("button", { name: /Customer/i }).count(),
      0,
    );
    assert.equal(await button(menu, "Workflow").count(), 0);
    assert.equal(calls.length, 0);
  }
  role = "admin";
  await page.goto(url);
  await history.waitFor();
  await currentPage("Customers");
  assert.deepEqual(await headings.allTextContents(), [
    "Daily work",
    "Bookings & customers",
    "Tours & pricing",
    "Communication",
    "System & access",
  ]);
  assert.equal(calls.at(-1).page, 1);
  const report = await panel.innerText();
  for (const text of [alex.name, email, "Booking value", "13,500", tourName[0]])
    assert.ok(report.includes(text), text);
  await button(panel, "Next page").click();
  await button(panel, "Booking history for " + bo.email).waitFor();
  assert.equal(calls.at(-1).page, 2);

  await page.setViewportSize({ width: 360, height: 800 });
  const filters = { search: email, from: "2026-11-01", to: "2026-11-30" };
  await field("from").fill(filters.to);
  await field("to").fill(filters.from);
  const apply = button(panel, "Apply filters");
  assert.ok(await apply.isDisabled());
  for (const [name, value] of Object.entries(filters))
    await field(name).fill(value);
  await apply.click();
  await history.waitFor();
  assert.deepEqual(calls.at(-1), { action: "customers", page: 1, ...filters });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(panel, "Export summary CSV").click(),
  ]);
  const csv = readFileSync(await download.path(), "utf8");
  assert.match(csv, /"Confirmed booking value \(THB\)",9000/);
  assert.match(csv, /Riverside trip",2/);
  assert.ok(csv.includes(filters.from) && csv.includes(filters.to));
  for (const personal of [alex.name, alex.email, alex.phone, visits[0].ref])
    assert.equal(csv.includes(personal), false);
  assert.doesNotMatch(await panel.innerText(), /13,500/);
  assert.equal(page.url(), url);
  await layout();

  // History is all-time, even when the report was restricted to November.
  await history.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(visits[0].ref).waitFor();
  assert.deepEqual(calls.at(-1), { action: "customerHistory", email, page: 1 });
  assert.match(await dialog.innerText(), /Garden route/);
  await layout();
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    "Booking history dialog exceeds phone width",
  );
  await button(dialog, "Next page").click();
  await dialog.getByText(visits[2].ref).waitFor();
  assert.match(await dialog.innerText(), /Cancelled/);
  assert.deepEqual(calls.at(-1), { action: "customerHistory", email, page: 2 });
  assert.equal(page.url(), url);
  await button(dialog, "Close").click();
  assert.equal(await field("search").inputValue(), email);
  await button(panel, "Reset").click();
  await panel.getByText(/13,500/).waitFor();
  for (const name of Object.keys(filters))
    assert.equal(await field(name).inputValue(), "");

  const toggle = button(aside, "Admin menu");
  const collapsed = async () => {
    await headings.first().waitFor({ state: "hidden" });
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  };
  await collapsed();
  for (const [current, next] of [
    ["Customers", "Notifications"],
    ["Notifications", "Customers"],
  ]) {
    await toggle.click();
    await headings.first().waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    await currentPage(current);
    await button(menu, next).click();
    await panel.getByRole("heading", { level: 1, name: next }).waitFor();
    await collapsed();
  }
  await history.waitFor();
  await toggle.click();
  await button(menu, "Workflow").click();
  await collapsed();
  await panel.getByRole("heading", { name: "Workflow" }).waitFor();
  assert.equal(await panel.locator("ol > li").count(), 6);
  assert.equal(await panel.locator('a[href="/en/reviews"]').count(), 1);
  await layout();
  await button(panel, "Customers").click();
  await history.waitFor();
  await page.goBack();
  await panel.getByRole("heading", { name: "Workflow" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Admin customer access, reporting, filters and all-time history passed.",
  );
} finally {
  await browser.close();
}
