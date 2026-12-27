import test from "node:test";
import assert from "node:assert/strict";
import {
  reminderTime,
  shouldRemind,
  renderTemplate,
  signTarget,
} from "../app/platform.ts";

test("Bangkok reminder is bounded by midnight", () => {
  assert.equal(
    reminderTime(new Date("2027-01-15T07:00:00+07:00"), 60).toISOString(),
    "2027-01-14T23:00:00.000Z",
  );
  assert.equal(
    reminderTime(new Date("2027-01-15T00:30:00+07:00"), 60).toISOString(),
    "2027-01-14T17:00:00.000Z",
  );
});
test("only confirmed pre-window bookings can get a reminder", () => {
  const at = (h) => new Date("2027-01-15T" + h + ":00+07:00");
  const record = { status: "CONFIRMED", meetingAt: at("07:00") };
  assert.equal(shouldRemind(record, at("05:59"), at("06:00"), 60), true);
  assert.equal(shouldRemind(record, at("06:30"), at("06:31"), 60), false);
  assert.equal(shouldRemind(record, at("05:59"), at("07:00"), 60), false);
  assert.equal(
    shouldRemind(
      { ...record, status: "CANCELLED" },
      at("05:59"),
      at("06:00"),
      60,
    ),
    false,
  );
});
test("reject unknown and broken template tokens", () => {
  assert.equal(
    renderTemplate("Meet {{time}}", { time: "07:00" }),
    "Meet 07:00",
  );
  for (const input of ["{{bad}}", "{{time}", "{{constructor}}"])
    assert.throws(() => renderTemplate(input, { time: "07:00" }));
});
test("QR signs resolve only to authorized internal destinations", () => {
  const sign = { destination: "TOUR_DETAIL", trip: 0, enabled: true };
  assert.equal(signTarget(sign, [true], true), "/?panel=detail&trip=0");
  assert.equal(signTarget(sign, [false], true), null);
  assert.equal(
    signTarget({ ...sign, expiresAt: "2000-01-01T00:00:00Z" }, [true], true),
    null,
  );
  assert.equal(
    signTarget({ ...sign, destination: "//external.invalid" }, [true], true),
    null,
  );
  assert.equal(
    signTarget({ ...sign, destination: "CHAT" }, [true], false),
    null,
  );
});
