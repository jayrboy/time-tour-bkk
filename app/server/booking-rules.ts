import { z } from "zod";

export type Channel = "WEB" | "ADMIN";
export type PricingConfig = {
  baseFare: number;
  extraFare: number;
  discountEnabled: boolean;
  discount: number;
};
export type BookingPolicy = PricingConfig & {
  version: number;
  quoteMinutes: number;
  tours: { active: boolean; name?: string[] }[];
};

export class BookingFault extends Error {
  readonly code: string;
  readonly details: object;
  readonly status: number;
  constructor(code: string, details: object = {}, status = 409) {
    super(code);
    this.code = code;
    this.details = details;
    this.status = status;
  }
}

export const dateSchema = z.iso.date();
export const slotSchema = z.enum(["morning", "late"]);
export const refSchema = z.string().regex(/^TTB-[A-Z0-9-]{6,40}$/);
export const selectionSchema = z.object({
  trip: z.int().nonnegative(),
  date: dateSchema,
  count: z.int().min(1).max(100),
  children: z.int().nonnegative().default(0),
  slot: slotSchema.default("morning"),
  extra: z.boolean(),
  service: z.enum(["private", "shared"]).default("private"),
});
export type Selection = z.infer<typeof selectionSchema>;

export function selection(input: unknown) {
  const item = selectionSchema.parse(input);
  if (item.children >= item.count) throw new BookingFault("INVALID", {}, 400);
  if (item.service === "private" && item.count > 4)
    throw new BookingFault("CAPACITY", { capacity: 4 });
  return item;
}

export const contactSchema = z.object({
  quoteId: z.uuid(),
  key: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\r\n]+$/),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .regex(/^(?:\+?[\d ()-]{6,24})?$/)
    .refine((value) => !value || /^\d{6,15}$/.test(value.replace(/\D/g, "")))
    .default(""),
  locale: z
    .union([z.literal(0), z.literal(1), z.literal("en-GB"), z.literal("th-TH")])
    .transform((v) =>
      v === 1 || v === "th-TH" ? ("th-TH" as const) : ("en-GB" as const),
    ),
  accepted: z.literal(true),
});

/** Persist all monetary amounts in satang. Only the HTTP/view layer converts to baht. */
export function calculate(
  rates: PricingConfig,
  extra: boolean,
  channel: Channel,
) {
  const base = Math.round(rates.baseFare * 100);
  const pickup = extra ? Math.round(rates.extraFare * 100) : 0;
  const subtotal = base + pickup;
  const bps =
    channel === "WEB" && rates.discountEnabled
      ? Math.round(rates.discount * 100)
      : 0;
  if (
    !Number.isSafeInteger(subtotal * 10000 + 5000) ||
    base <= 0 ||
    pickup < 0 ||
    !Number.isInteger(bps) ||
    bps < 0 ||
    bps > 10000
  )
    throw new BookingFault("PRICE_PENDING");
  const discount = Math.floor((subtotal * bps + 5000) / 10000);
  return { base, pickup, subtotal, bps, discount, total: subtotal - discount };
}
export type Money = ReturnType<typeof calculate>;
export function amounts(price: Money) {
  return {
    baseFare: price.base / 100,
    pickupFee: price.pickup / 100,
    subtotal: price.subtotal / 100,
    discountPercent: price.bps / 100,
    discountAmount: price.discount / 100,
    total: price.total / 100,
  };
}

export const dayInBangkok = (now: Date) =>
  new Date(+now + 7 * 3600000).toISOString().slice(0, 10);
export const dayAfter = (date: string, days = 1) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const instant = (date: string, time: string) =>
  new Date(date + "T" + time + ":00+07:00");
export function schedule({
  date,
  slot,
  extra,
}: Pick<Selection, "date" | "slot" | "extra">) {
  const [meetTime, departureTime, returnTime] =
    slot === "late" ? ["08:00", "08:30", "19:00"] : ["07:00", "07:30", "18:00"];
  const meetingAt = instant(date, meetTime);
  return {
    meetingAt,
    meetTime,
    departureTime,
    returnTime,
    departureAt: instant(date, departureTime),
    returnAt: instant(date, returnTime),
    pickup: extra
      ? ["Siam BTS exit 2", "BTS สยาม ทางออก 2"]
      : ["Victory Monument BTS exit 1", "BTS อนุสาวรีย์ชัยสมรภูมิ ทางออก 1"],
    cutoffAt: new Date(+meetingAt - 15 * 60000),
    // The UAT car needs 15 minutes to prepare and 15 minutes to turn around.
    start: slot === "late" ? "07:45" : "06:45",
    end: slot === "late" ? "19:15" : "18:15",
  };
}

/** Minute precision matches every bookable time. Half-open intervals allow adjacent runs. */
export function minutes(date: string, start: string, end: string) {
  const from = +instant(date, start) / 60000,
    until = +instant(date, end) / 60000;
  if (!(until > from && until - from <= 1440))
    throw new BookingFault("INVALID", {}, 400);
  return Array.from({ length: until - from }, (_, i) => "car1:" + (from + i));
}
export function departureToken({
  date,
  trip,
  slot,
}: Pick<Selection, "date" | "trip" | "slot">) {
  return ["run", date, trip, slot].join(":");
}
export function bookingLocks(choice: Selection) {
  const { start, end } = schedule(choice);
  return [departureToken(choice), ...minutes(choice.date, start, end)];
}
