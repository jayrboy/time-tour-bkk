import test from "node:test";
import assert from "node:assert/strict";
test("an automatic USD estimate uses a recent USD/THB quote, with manual fallback", async (t) => {
  const { usdDisplay } = await import("../app/server/currency.ts");
  const fetchRate = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      base: "THB",
      quote: "USD",
      rate: 32,
      date: new Date().toISOString().slice(0, 10),
    }),
  );
  assert.deepEqual(await usdDisplay(false, 34), { usdRate: 34 });
  assert.equal(fetchRate.mock.calls.length, 0);
  assert.deepEqual(await usdDisplay(true, 34), { usdRate: 34 });
  const date = new Date().toISOString().slice(0, 10);
  fetchRate.mock.mockImplementation(async () =>
    Response.json({ base: "USD", quote: "THB", rate: 33.75, date }),
  );
  assert.deepEqual(await usdDisplay(true, 34), {
    usdRate: 33.75,
    usdDate: date,
  });
});
