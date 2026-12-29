export const roles = ["admin", "staff", "developer", "viewer"] as const;
export type Role = (typeof roles)[number];
export type Account = { id: string; role: Role };
export type Sign = {
  code: string;
  label: string[];
  location: string;
  enabled: boolean;
  trip: number;
  destination: string;
  startsAt: string;
  expiresAt: string;
};
export function signTarget(
  sign: Sign,
  active: boolean[],
  chat: boolean,
  now = Date.now(),
) {
  if (
    !sign.enabled ||
    (sign.startsAt && Date.parse(sign.startsAt) > now) ||
    (sign.expiresAt && Date.parse(sign.expiresAt) <= now)
  )
    return null;
  switch (sign.destination) {
    case "HOME":
      return "/";
    case "TOURS":
      return "/?panel=tours";
    case "MY_TRIP":
      return "/?panel=list";
    case "TOUR_DETAIL":
      return active[sign.trip] ? "/?panel=detail&trip=" + sign.trip : null;
    case "CHAT":
      return chat ? "/?panel=chat" : null;
    default:
      return null;
  }
}
export function reminderTime(meeting: Date, minutes: number) {
  const day = new Date(+meeting + 7 * 3600000).toISOString().slice(0, 10);
  return new Date(
    Math.max(Date.parse(day + "T00:00:00+07:00"), +meeting - minutes * 60000),
  );
}
export function shouldRemind(
  row: { status: string; meetingAt: Date },
  changed: Date,
  now: Date,
  minutes: number,
) {
  const start = reminderTime(row.meetingAt, minutes);
  return (
    row.status === "CONFIRMED" &&
    changed < start &&
    now >= start &&
    now < row.meetingAt
  );
}
// Preview and publication must accept the same variables for each event.
export function templateSample(
  event: string,
  data: Record<string, string | number>,
) {
  let keys: string[];
  if (event === "NEWS_PUBLISHED") keys = ["headline"];
  else if (event === "CHAT_WAITING") keys = ["queueName", "requestedTime"];
  else if (event.startsWith("CHAT") || event === "STAFF_REPLIED") keys = [];
  else if (event === "EMAIL_FAILED") keys = ["bookingRef"];
  else
    keys = [
      "tourName",
      "bookingRef",
      "tripDate",
      "meetingTime",
      "departureTime",
      "meetingPoint",
      "passengerCount",
    ];
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => keys.includes(key)),
  );
}

export function renderTemplate(
  input: string,
  values: Record<string, string | number>,
) {
  const token = /\{\{(\w+)\}\}/g;
  if (/[{}]/.test(input.replace(token, "")))
    throw new Error("INVALID_TEMPLATE");
  return input.replace(token, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error("UNKNOWN_VARIABLE");
    return String(values[key]);
  });
}
export function localTime(date: string | Date, lang: number) {
  return new Date(date).toLocaleString(lang ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
export const asBangkokInput = (value: string) =>
  value
    ? new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0, 16)
    : "";
export const fromBangkokInput = (value: string) =>
  value ? new Date(value + ":00+07:00").toISOString() : "";
