import { z } from "zod";
import { grants } from "./auth";
import { db } from "./db";
import { settings } from "./settings";
import { BookingFault, refSchema } from "./booking-rules";
import {
  BookingStore,
  type BookingFilter,
  type BookingRecord,
} from "./booking-store";

export type { BookingRecord };
export const reservations = new BookingStore(db, settings);
export const preview = (input: unknown) => reservations.quote(null, input);
export const bookingRows = (filter: BookingFilter = {}) =>
  reservations.rows(filter);

export async function guestRows(owner: string, ref?: string) {
  z.uuid().parse(owner);
  if (ref !== undefined) refSchema.parse(ref);
  return reservations.rows(
    ref ? { owner, ref } : { owner },
    await grants(owner),
  );
}
export async function authorizedBooking(owner: string, reference: unknown) {
  const [row] = await guestRows(owner, refSchema.parse(reference));
  if (!row) throw new BookingFault("NOT_FOUND", {}, 404);
  return row;
}
export async function updateVerifiedEmail(
  owner: string,
  ref: string,
  email: string,
) {
  const row = await authorizedBooking(owner, ref);
  await reservations.verifyEmail(row, email);
  if (row.email !== email.toLowerCase())
    await db
      .collection("guestGrants")
      .deleteMany({ ref, owner: { $ne: owner } });
}

/** Whitelist public fields. Never echo keys, hashes, guest tokens, or worker events. */
export function receipt(row: BookingRecord, admin = false) {
  const {
    trip,
    date,
    count,
    children,
    largeBags,
    slot,
    service,
    extra,
    ref,
    status,
    payment,
    pickupPaymentPercent,
    meetTime,
    departureTime,
    returnTime,
    pickup,
    pickupId,
    pickupPoint,
    pickupAddress,
    planId,
    planName,
    days,
    locale,
    notificationLocale,
    baseFare,
    pickupFee,
    subtotal,
    discountPercent,
    discountAmount,
    total,
    changeRequested,
    conditions,
    tourName,
    scheduleVersion,
    channel,
    createdAt,
  } = row;
  return {
    trip,
    date,
    count,
    children,
    largeBags,
    slot,
    service,
    extra,
    ref,
    status,
    payment,
    pickupPaymentPercent,
    meetTime,
    departureTime,
    returnTime,
    pickup,
    pickupId,
    pickupPoint,
    pickupAddress,
    planId,
    planName,
    days,
    locale,
    notificationLocale,
    baseFare,
    pickupFee,
    subtotal,
    discountPercent,
    discountAmount,
    total,
    changeRequested,
    conditions,
    tourName,
    scheduleVersion,
    channel,
    createdAt,
    ...(admin
      ? {
          name: row.name,
          email: row.email,
          phone: row.phone,
          changeReason: row.changeReason,
          vehicleId: row.vehicleId,
          emailVerifiedAt: row.emailVerifiedAt,
          cancellationReason: row.cancellationReason,
        }
      : {}),
  };
}
