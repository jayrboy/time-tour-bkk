import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calendarDate,
  money,
  quotedMoney,
  travelDates,
  preview,
  rowTimes,
  validDay,
  dayAfter,
  itinerary,
  availabilityKey,
  firstDeparture,
} from "../app/passenger/model.ts";
import { normalizeTour, tourSlots } from "../app/tour-catalog.ts";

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

test("both pickup points and all route stops use the selected legacy departure", () => {
  const tour = normalizeTour(
    { departures: ["07:30", "08:30"], durationMinutes: 660 },
    0,
  );
  const morning = itinerary(tour, { extra: false, slot: "morning" }, 0);
  const late = itinerary(tour, { extra: true, slot: "late" }, 1);
  assert.equal(morning.length, tour.stops.length + 2);
  assert.equal(morning[0].time, "07:00–07:30");
  assert.equal(late[0].time, "08:00–08:30");
  assert.deepEqual(morning[0].point, morning.at(-1).point);
  assert.notDeepEqual(morning[0].point, late[0].point);
  assert.equal(late.at(-1).time, "19:00");
  assert.equal(rowTimes("late").returnTime, "19:00");
});

test("five morning slots cover 8.5 hours including pickup and return", () => {
  const tour = normalizeTour({}, 0);
  const times = tourSlots(tour).map((slot) => rowTimes(slot, tour));
  assert.deepEqual(
    times.map((t) => t.meetTime),
    ["07:30", "08:00", "08:30", "09:00", "09:30"],
  );
  assert.deepEqual(
    times.map((t) => t.returnTime),
    ["16:00", "16:30", "17:00", "17:30", "18:00"],
  );
  assert.ok(times.every((t) => t.meetTime === t.departureTime));
  const next = (time) =>
    firstDeparture(new Date("2027-01-15T" + time + ":00+07:00"), tour);
  assert.equal(next("07:15").slot, "eight");
  assert.equal(next("08:45").slot, "last");
  assert.equal(next("09:15").minDate, "2027-01-16");
});
test("short charters have distinct windows, 7 hours and no discount even for multiple days", () => {
  const island = normalizeTour({}, 11);
  const city = normalizeTour({}, 12);
  for (const [tour, start, slots] of [
    [island, "07:30", 7],
    [city, "08:30", 5],
  ]) {
    const times = tourSlots(tour).map((slot) => rowTimes(slot, tour));
    assert.equal(times.length, slots);
    assert.equal(times[0].meetTime, start);
    assert.equal(times.at(-1).meetTime, "10:30");
    assert.equal(times.at(-1).returnTime, "17:30");
    assert.equal(preview(settings, false, tour, 2).total, 2400);
    assert.equal(preview(settings, false, tour).discountPercent, 0);
    assert.equal(
      firstDeparture(new Date("2027-01-15T10:14:00+07:00"), tour).slot,
      tourSlots(tour).at(-1),
    );
    assert.equal(
      firstDeparture(new Date("2027-01-15T10:15:00+07:00"), tour).minDate,
      "2027-01-16",
    );
  }
});

test("Ayothaya market plan adjusts to pickup and reserves the return journey", () => {
  const tour = normalizeTour({}, 0);
  const option = { planId: "ayothaya-market", slot: "last", extra: false };
  const stops = itinerary(tour, option, 1);
  assert.deepEqual(
    stops.map((s) => s.time),
    [
      "09:30",
      "11:00–11:45",
      "12:15–14:00",
      "14:25–15:10",
      "15:30–16:15",
      "18:00",
    ],
  );
  assert.match(stops[1].name, /หลวงพ่อโต/);
  assert.match(stops[2].name, /ตลาดน้ำ/);
  const hotel = itinerary(
    tour,
    { ...option, pickupId: "hotel", slot: "morning" },
    0,
  );
  assert.equal(hotel[1].time, "10:15–12:00");
  assert.equal(hotel.at(-1).time, "13:30–14:15");
  assert.equal(
    itinerary(tour, { ...option, planId: undefined }, 0)[1].time,
    "",
  );
});

test("alternate routes use their own points and exclude private hotel addresses", () => {
  const tour = normalizeTour({}, 0);
  const plan = tour.plans[0];
  const stops = itinerary(
    tour,
    { extra: false, slot: "nine", planId: plan.id, pickupId: "hotel" },
    1,
  );
  assert.deepEqual(
    stops.map((s) => s.name),
    plan.stops.map((s) => s[1]),
  );
  assert.deepEqual(
    stops.map((s) => s.point),
    plan.points,
  );
  const airport = normalizeTour({}, 9);
  assert.equal(
    itinerary(airport, { extra: false, slot: "last" }, 1).length,
    airport.stops.length,
  );
});
test("charters use the minimum days, a single pickup fee and provincial discounts only", () => {
  for (const id of [3, 6]) {
    const tour = normalizeTour({}, id);
    assert.equal(tour.minDays, 2);
    assert.equal(preview(settings, true, tour).total, 5670);
    assert.equal(preview(settings, true, tour, 3).total, 8370);
  }
  assert.equal(preview(settings, false, normalizeTour({}, 1)).total, 1500);
  assert.equal(preview(settings, false, normalizeTour({}, 9)).total, 700);
  assert.equal(quotedMoney(700, 1, 35), "≈ USD 20.00");
  assert.equal(quotedMoney(700, 0, 0), "THB 700");
  assert.equal(travelDates("2028-02-28", 3, 0), "28 Feb 2028 – 1 Mar 2028");
});

test("availability results are keyed by passenger, departure and date, independently of locale", () => {
  const original = {
    date: "2027-01-15",
    count: 3,
    slot: "morning",
    lang: 0,
  };
  const key = availabilityKey(original);
  assert.equal(key, availabilityKey({ ...original, lang: 1 }));
  for (const update of [
    { date: "2027-01-20" },
    { count: 4 },
    { slot: "late" },
  ]) {
    assert.notEqual(key, availabilityKey({ ...original, ...update }));
  }
});
