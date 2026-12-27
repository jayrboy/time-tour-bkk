import { test } from "node:test";
import assert from "node:assert/strict";
import { answer } from "../app/server/chatAssistant.ts";
import { canAct, queueState, staffHistory } from "../app/server/chatPolicy.ts";

const current = {
  trip: 0,
  date: "2027-01-15",
  count: 1,
  children: 0,
  extra: false,
  shared: false,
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
    if (input.service === "shared") return { status: "PRICE_PENDING" };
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

test("Thai relative dates use Bangkok time, carry party size and ask for pickup", async () => {
  const first = await answer("ไปอยุธยา 3 คน เสาร์นี้เท่าไร", 1, current, tools);
  assert.equal(first.choice.date, "2027-01-16");
  assert.equal(first.choice.count, 3);
  assert.match(first.text, /16 ม.ค. 2570/);
  assert.match(first.text, /จุดรับ/);
  const second = await answer(
    "ผู้ใหญ่ 2 เด็ก 1 รับจุดพิเศษ รถเหมาต่างกันเท่าไร",
    1,
    first.choice,
    tools,
  );
  assert.equal(second.choice.children, 1);
  assert.equal(second.choice.count, 3);
  assert.equal(second.choice.extra, true);
  assert.equal(second.card.total, 2970);
  assert.equal(second.card.discountAmount, 330);
  assert.equal(second.card.subtotal, 3300);
  assert.match(second.text, /เหมารายวันเป็นระยะทาง/);
});

test("pending service cannot open checkout, private pickup hands off for review only", async () => {
  const shared = await answer("เอาทัวร์ร่วม จองเลย", 1, current, tools);
  assert.match(shared.text, /เหมารายวันเป็นระยะทาง/);
  assert.equal(shared.card, undefined);
  assert.equal(shared.handoff, true);
  const car = await answer(
    "Book the private car with standard pickup.",
    0,
    shared.choice,
    tools,
  );
  assert.equal(car.card.total, 2700);
  assert.equal(car.choice.shared, false);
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
        if (input.service === "shared") return { status: "PRICE_PENDING" };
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
    /ยืนยันการจองแล้ว/,
  );
  const ok = await answer(query, 1, current, {
    ...tools,
    status: async () => "CONFIRMED",
  });
  assert.match(ok.text, /ยืนยันการจองแล้ว/);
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
  assert.equal(flip.lang, 1);
  assert.deepEqual(flip.choice, current);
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
