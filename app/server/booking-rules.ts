import { z } from "zod";
import { defaultPickups, pickupIdFor, type Pickup } from "../master-data";
import {
  allSlots,
  clockTime,
  toMinutes,
  tourTimes,
  type CatalogTour,
  type TourClock,
} from "../tour-catalog";

import { fareBreakdown, type PricingConfig, type Channel } from "../fares";
export { amounts, type Money, type Channel } from "../fares";
export type BookingPolicy = PricingConfig & {
  version: number;
  quoteMinutes: number;
  pickups?: Pickup[];
  tours: (Partial<CatalogTour> & { active: boolean })[];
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
export const slotSchema = z.enum(allSlots);
export const refSchema = z.string().regex(/^TTB-[A-Z0-9-]{6,40}$/);
const identifier = z.string().regex(/^[a-z0-9-]{1,64}$/i);
export const selectionSchema = z.object({
  trip: z.int().nonnegative(),
  date: dateSchema,
  count: z.int().min(1).max(100),
  children: z.int().nonnegative().default(0),
  slot: slotSchema.default("morning"),
  extra: z.boolean(),
  service: z.literal("private").default("private"),
  pickupId: identifier.optional(),
  pickupAddress: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .regex(/^[^\r\n]+$/)
    .optional(),
  planId: identifier.optional(),
  days: z.int().min(1).max(7).optional(),
  largeBags: z.int().min(0).max(2).optional(),
});
export type Selection = z.infer<typeof selectionSchema>;

export function selection(input: unknown) {
  const item = selectionSchema.parse(input);
  if (item.children >= item.count) throw new BookingFault("INVALID", {}, 400);
  if (item.count > 4) throw new BookingFault("CAPACITY", { capacity: 4 });
  return item;
}

export function resolvePickup(policy: BookingPolicy, choice: Selection) {
  const id = pickupIdFor(choice);
  const entry = (policy.pickups ?? defaultPickups).find(
    (p) => p.id === id && p.active,
  );
  if (!entry) throw new BookingFault("CLOSED");
  // Old stand-alone policies had just a binary pickup charge.
  const extra = policy.pickups ? entry.extra : choice.extra;
  if (
    extra !== choice.extra ||
    (policy.tours[choice.trip]?.kind === "airport" && id !== "hotel")
  )
    throw new BookingFault("INVALID", {}, 400);
  if (id === "hotel") {
    const address = choice.pickupAddress;
    if (!address) throw new BookingFault("INVALID", {}, 400);
    return { pickupId: id, pickup: [address, address] };
  }
  if (choice.pickupAddress) throw new BookingFault("INVALID", {}, 400);
  return { pickupId: id, pickup: entry.name, pickupPoint: entry.point };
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
  days = 1,
) {
  const fare = fareBreakdown(rates, extra, channel, days);
  const { base, pickup, subtotal, bps } = fare;
  if (
    !Number.isSafeInteger(subtotal * 10000 + 5000) ||
    base <= 0 ||
    pickup < 0 ||
    !Number.isInteger(bps) ||
    bps < 0 ||
    bps > 10000
  )
    throw new BookingFault("PRICE_PENDING");
  return fare;
}
export const dayInBangkok = (now: Date) =>
  new Date(+now + 7 * 3600000).toISOString().slice(0, 10);
export const dayAfter = (date: string, days = 1) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const instant = (date: string, time: string) =>
  new Date(date + "T" + time + ":00+07:00");
export function schedule(
  {
    date,
    slot,
    extra,
    days = 1,
  }: Pick<Selection, "date" | "slot" | "extra" | "days">,
  tour?: TourClock,
) {
  const { meetTime, departureTime, returnTime } = tourTimes(slot, tour);
  const meetingAt = instant(date, meetTime);
  return {
    meetingAt,
    meetTime,
    departureTime,
    returnTime,
    departureAt: instant(date, departureTime),
    returnAt: instant(dayAfter(date, days - 1), returnTime),
    pickup: extra
      ? ["Siam BTS exit 2", "BTS สยาม ทางออก 2"]
      : ["Victory Monument BTS exit 1", "BTS อนุสาวรีย์ชัยสมรภูมิ ทางออก 1"],
    cutoffAt: new Date(+meetingAt - 15 * 60000),
    // The car needs 15 minutes to prepare and 15 minutes to turn around.
    start: clockTime(toMinutes(meetTime) - 15),
    end: clockTime(toMinutes(returnTime) + 15),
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
export function bookingLocks(choice: Selection, tour?: TourClock) {
  const { start, end } = schedule(choice, tour);
  return Array.from({ length: choice.days ?? 1 }, (_, i) => {
    const date = dayAfter(choice.date, i);
    return [departureToken({ ...choice, date }), ...minutes(date, start, end)];
  }).flat();
}
