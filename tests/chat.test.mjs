import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, chatAssistant } from "../app/server/chatAssistant.ts";
import { defaultPickups } from "../app/master-data.ts";
import { normalizeTour } from "../app/tour-catalog.ts";
import { canAct, queueState, staffHistory } from "../app/server/chatPolicy.ts";

const current = {
  trip: 0,
  date: "2027-01-15",
  count: 1,
  children: 0,
  extra: false,
  slot: "morning",
};
const tools = {
  tours: [
    {
      active: true,
      name: ["Ayutthaya", "อยุธยา"],
      place: ["Ayutthaya", "อยุธยา"],
      stops: [["Temple", "วัด"]],
    },
    {
      active: false,
      name: ["Hidden tour", "ทัวร์ลับ"],
      place: ["Hidden", "ลับ"],
      stops: [],
    },
  ],
  now: new Date("2027-01-14T17:01:00Z"),
  async quote(input) {
    assert.equal(input.trip, 0);
    assert.equal(input.service, "private");
    return {
      status: "OK",
      available: true,
      subtotal: input.extra ? 3300 : 3000,
      discountAmount: input.extra ? 330 : 300,
      total: input.extra ? 2970 : 2700,
      discountPercent: 10,
    };
  },
  async status() {
    return null;
  },
};

test("Thai questions receive English answers, using Bangkok dates and free Siam pickup", async () => {
  const first = await answer("ไปอยุธยา 3 คน เสาร์นี้เท่าไร", 1, current, tools);
  assert.equal(first.choice.date, "2027-01-16");
  assert.equal(first.choice.count, 3);
  assert.match(first.text, /16 Jan 2027/);
  assert.match(first.text, /Which pickup/);
  assert.equal(first.lang, 0);
  const second = await answer(
    "ผู้ใหญ่ 2 เด็ก 1 รับที่สยาม รถเหมาเท่าไร",
    1,
    first.choice,
    tools,
  );
  assert.equal(second.choice.children, 1);
  assert.equal(second.choice.count, 3);
  assert.equal(second.choice.extra, false);
  assert.equal(second.choice.pickupId, "1");
  assert.equal(second.card.total, 2700);
  assert.equal(second.card.discountAmount, 300);
  assert.equal(second.card.subtotal, 3000);
  assert.match(second.text, /Siam BTS/);
  assert.doesNotMatch(second.text, /[ก-๙]/);
});

test("only private trips can reach the booking screen", async () => {
  const shared = await answer("เอาทัวร์ร่วม จองเลย", 1, current, tools);
  assert.match(shared.text, /Only private cars/);
  assert.equal(shared.card, undefined);
  const car = await answer(
    "Book the private car with standard pickup.",
    0,
    shared.choice,
    tools,
  );
  assert.equal(car.card.total, 2700);
  assert.equal(car.choice.extra, false);
  assert.equal(
    (await answer("Book private for 5 people", 0, current, tools)).card,
    undefined,
  );
});

test("only available departures are offered, with times from booking service", async () => {
  const result = await answer(
    "Ayutthaya this Saturday for 3 people, how much?",
    0,
    current,
    {
      ...tools,
      async quote(input) {
        if (input.slot === "morning")
          return { status: "CLOSED", available: false };
        return {
          ...(await tools.quote(input)),
          meetTime: "08:00",
          departureTime: "08:30",
          returnTime: "19:00",
        };
      },
    },
  );
  assert.deepEqual(result.departures, [
    {
      slot: "late",
      meetTime: "08:00",
      departureTime: "08:30",
      returnTime: "19:00",
    },
  ]);
  assert.equal(result.card, undefined);
});

test("status uses the interrupted request only and never guesses success", async () => {
  const query = "กดยืนยันแล้วเน็ตหลุด จองได้หรือยัง";
  assert.doesNotMatch(
    (await answer(query, 1, current, tools)).text,
    /Booking confirmed/,
  );
  const ok = await answer(query, 1, current, {
    ...tools,
    status: async () => "CONFIRMED",
  });
  assert.match(ok.text, /Booking confirmed/);
  assert.equal(ok.card, undefined);
  const denied = await answer("Show another passenger's booking", 0, current, {
    ...tools,
    status: async () => assert.fail("must not query"),
    quote: async () => assert.fail("must not quote"),
  });
  assert.match(denied.text, /own/i);
});

test("unpublished tours, tool failures and handoff intent cannot generate bookings", async () => {
  const search = await answer("show all tours", 0, current, tools);
  assert.ok(search.tours.some((t) => t.trip === 0));
  assert.ok(search.tours.every((t) => t.trip !== 1));
  assert.equal(
    (await answer("ขอคุยกับเจ้าหน้าที่", 1, current, tools)).handoff,
    true,
  );
  const outage = await answer("Price?", 0, current, {
    ...tools,
    quote: async () => {
      throw Error();
    },
  });
  assert.equal(outage.card, undefined);
  assert.equal(outage.handoff, true);
  const flip = await answer("Please reply in Thai", 0, current, tools);
  assert.equal(flip.lang, 0);
  assert.match(flip.text, /English/);
  assert.deepEqual(flip.choice, { ...current, days: 1, pickupId: "0" });
});

test("live bilingual pickup names, overlap, active flags and fee snapshots drive prices", async () => {
  const config = {
    ...tools,
    pickups: [
      { ...defaultPickups[0], name: ["Pier", "ท่าเรือ"] },
      {
        ...defaultPickups[1],
        name: ["Pier East", "ท่าเรือตะวันออก"],
        id: "east",
        extra: true,
        bangkok: false,
      },
      {
        ...defaultPickups[1],
        name: ["Closed Pier", "ท่าเรือปิด"],
        id: "closed",
        active: false,
      },
    ],
  };
  const first = await answer("Price from pier east?", 0, current, config);
  assert.equal(first.choice.pickupId, "east");
  assert.equal(first.card.total, 2970);
  const same = await answer(
    "เช็กราคารถเหมา",
    1,
    { ...first.choice, extra: false },
    config,
  );
  assert.equal(same.card.total, 2970);
  assert.match(same.text, /Pier East/);
  const free = await answer("รถเหมาจุดปกติราคาเท่าไหร่", 1, first.choice, config);
  assert.equal(free.choice.pickupId, "0");
  assert.equal(free.card.total, 2700);
  for (const [text, pickupId] of [
    ["price at closed pier", "0"],
    ["เช็กราคาท่าเรือปิด", "0"],
    ["price", "missing"],
  ]) {
    const unavailable = await answer(text, 1, { ...current, pickupId }, config);
    assert.match(unavailable.text, /unavailable/);
    assert.doesNotMatch(unavailable.text, /Closed Pier/);
    assert.equal(unavailable.card, undefined);
  }
});

test("five departures, alternative plans, multi-day minima and airport pickup", async () => {
  const tours = Array.from({ length: 13 }, (_, i) => normalizeTour({}, i));
  const config = {
    ...tools,
    tours,
    quote: async (input) => ({
      ...(await tools.quote({ ...input, trip: 0 })),
      meetTime: input.slot,
      departureTime: input.slot,
      returnTime: "18:00",
    }),
  };
  const first = await answer("หัวหิน 09:00 ราคาเท่าไหร่", 1, current, config);
  assert.equal(first.choice.trip, 3);
  assert.equal(first.choice.days, 2);
  assert.equal(first.choice.slot, "nine");
  assert.equal(first.departures.length, 5);
  assert.match(first.text, /8 hours 30 min per day/);
  const adjusted = await answer("Hua Hin duration", 0, current, {
    ...config,
    tours: tours.map((tour, i) =>
      i === 3 ? { ...tour, durationMinutes: 485 } : tour,
    ),
  });
  assert.match(adjusted.text, /8 hours 5 min per day/);
  assert.match(first.text, /parking/);
  const tooShort = await answer(
    "Kanchanaburi price for 1 day",
    0,
    current,
    config,
  );
  assert.equal(tooShort.card, undefined);
  assert.match(tooShort.text, /requires 2/);
  const route = await answer(
    "3 days Hills and gardens",
    0,
    first.choice,
    config,
  );
  assert.equal(route.choice.planId, "alternate");
  assert.equal(route.choice.days, 3);
  assert.match(route.text, /Khao Hin Lek Fai/);
  const airport = await answer(
    "ไปสนามบินสุวรรณภูมิราคาเท่าไหร่",
    1,
    route.choice,
    config,
  );
  assert.equal(airport.choice.trip, 9);
  assert.equal(airport.choice.days, 1);
  assert.equal(airport.choice.pickupId, "hotel");
  assert.equal(airport.choice.planId, undefined);
  assert.match(airport.text, /One-way/);
  const koKret = await answer("เกาะเกร็ด 10:30 ราคาเท่าไร", 1, current, config);
  assert.equal(koKret.choice.trip, 11);
  assert.equal(koKret.choice.slot, "ten-thirty");
  assert.equal(koKret.departures.length, 7);
  assert.match(koKret.text, /50% of the total at pickup/);
  const ancient = await answer(
    "Ancient City Samut Prakan tickets 10:30",
    0,
    koKret.choice,
    config,
  );
  assert.equal(ancient.choice.trip, 12);
  assert.equal(ancient.choice.slot, "last");
  assert.match(ancient.text, /Admission tickets are not included/);
  const market = await answer("เที่ยวอยุธยา + ตลาดน้ำ", 1, current, config);
  assert.equal(market.choice.planId, "ayothaya-market");
  assert.match(market.text, /Wat Phanan Choeng/);
});

test("support hours, permission revocation, transfer, and assignment restrict replies", () => {
  assert.equal(queueState(new Date("2027-01-15T01:00:00Z"), true), "WAITING");
  assert.equal(queueState(new Date("2027-01-15T13:00:00Z"), true), "OFFLINE");
  assert.equal(queueState(new Date("2027-01-15T01:00:00Z"), false), "OFFLINE");
  assert.equal(
    queueState(new Date("2027-01-15T01:00:00Z"), true, ["2027-01-15"]),
    "OFFLINE",
  );
  const alice = { role: "staff", id: "a" };
  const room = { status: "HUMAN", assignee: "a", team: "tour-support" };
  assert.equal(canAct(alice, room, "reply"), true);
  assert.equal(canAct({ ...alice, role: "viewer" }, room, "reply"), false);
  assert.equal(canAct({ ...alice, role: "developer" }, room, "reply"), false);
  assert.equal(canAct({ ...alice, id: "b" }, room, "reply"), false);
  assert.equal(canAct(alice, { ...room, status: "WAITING" }, "reply"), false);
  assert.equal(canAct(alice, room, "claim"), false);
  assert.equal(
    canAct(alice, { status: "WAITING", team: "supervisor" }, "claim"),
    false,
  );
  assert.equal(
    canAct(
      { role: "admin", id: "b" },
      { status: "OFFLINE", team: "supervisor" },
      "claim",
    ),
    true,
  );
});

test("staff transcript includes only messages explicitly shared with support", () => {
  const messages = [
    { id: "1", text: "private", visible: false },
    { id: "2", text: "shared", visible: true },
    { id: "3", text: "reply", visible: true },
  ];
  assert.deepEqual(
    staffHistory(messages).map((m) => m.id),
    ["2", "3"],
  );
});

test("external AI requires explicit opt-in and a provider", async () => {
  const previous = process.env.TTB_AI_ENABLED;
  const provider = async () => { throw new Error("Unexpected AI request"); };
  const args = ["show all tours", 0, current, tools];
  try {
    delete process.env.TTB_AI_ENABLED;
    const local = await answer(...args);
    assert.deepEqual(await chatAssistant(provider).answer(...args), local);
    for (const value of ["false", "", "1", "yes"]) {
      process.env.TTB_AI_ENABLED = value;
      assert.deepEqual(await chatAssistant(provider).answer(...args), local);
    }
    process.env.TTB_AI_ENABLED = "true";
    assert.equal(chatAssistant(provider).answer, provider);
    assert.deepEqual(await answer(...args), local);
  } finally {
    if (previous === undefined) delete process.env.TTB_AI_ENABLED;
    else process.env.TTB_AI_ENABLED = previous;
  }
});
