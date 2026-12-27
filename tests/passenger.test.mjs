import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calendarDate,
  money,
  preview,
  rowTimes,
  validDay,
  dayAfter,
  itinerary,
  availabilityKey,
  firstDeparture,
} from "../app/passenger/model.ts";

test("the first available departure follows Bangkok cutoffs even across UTC midnight", () => {
  const check = (time) =>
    firstDeparture(new Date("2027-01-15T" + time + ":00+07:00"));
  assert.deepEqual(check("06:30"), { minDate: "2027-01-15", slot: "morning" });
  assert.deepEqual(check("06:45"), { minDate: "2027-01-15", slot: "late" });
  assert.deepEqual(check("07:45"), { minDate: "2027-01-16", slot: "morning" });
});

const settings = {
  discount: 10,
  discountEnabled: true,
  baseFare: 3000,
  extraFare: 300,
};

test("booking language changes presentation without changing the calendar day or money", () => {
  assert.equal(calendarDate("2027-01-15", 0), "15 Jan 2027");
  assert.equal(calendarDate("2027-01-15", 1), "15 ม.ค. 2570");
  assert.equal(money(2970, 0), "THB 2,970");
  assert.equal(money(2970, 1), "2,970 บาท");
  assert.equal(dayAfter("2028-02-28"), "2028-02-29");
  assert.equal(validDay("2027-02-30"), false);
  assert.equal(validDay("wrong date"), false);
});

test("a private vehicle preview includes the pickup before applying the discount once", () => {
  assert.equal(preview(settings, false).total, 2700);
  assert.equal(preview(settings, true).total, 2970);
  assert.equal(preview({ ...settings, discount: 5 }, true).total, 3135);
  assert.equal(
    preview({ ...settings, discountEnabled: false }, true).total,
    3300,
  );
  assert.equal(
    preview({ ...settings, baseFare: 3000.05 }, false).discountAmount,
    300.01,
  );
});

test("both pickup points and all six stops use the selected departure", () => {
  const tour = { stops: [["First"], ["Second"], ["Third"]] };
  const morning = itinerary(tour, 0, false, "morning", 0);
  const late = itinerary(tour, 0, true, "late", 1);
  assert.equal(morning.length, 6);
  assert.equal(morning[3].time, "12:15–13:30");
  assert.equal(morning[0].time, "07:00–07:30");
  assert.equal(late[0].time, "08:00–08:30");
  assert.deepEqual(morning[0].point, morning[5].point);
  assert.notDeepEqual(morning[0].point, late[0].point);
  assert.equal(late[5].time, "19:00");
  assert.equal(rowTimes("late").returnTime, "19:00");
});

test("availability results are keyed by passenger, departure, service and date, independently of locale", () => {
  const original = {
    date: "2027-01-15",
    count: 3,
    shared: false,
    slot: "morning",
    lang: 0,
  };
  const key = availabilityKey(original);
  assert.equal(key, availabilityKey({ ...original, lang: 1 }));
  for (const update of [
    { date: "2027-01-20" },
    { count: 4 },
    { shared: true },
    { slot: "late" },
  ]) {
    assert.notEqual(key, availabilityKey({ ...original, ...update }));
  }
});
