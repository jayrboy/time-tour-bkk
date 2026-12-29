import { randomUUID } from "node:crypto";
import { environment, secureRequest } from "../../server/hosting";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  rateLimit,
  staff,
  guestId,
  guestToken,
  lifetime,
} from "../../server/auth";
import {
  authorizedBooking,
  guestRows,
  preview,
  receipt,
  reservations,
  type BookingRecord,
} from "../../server/booking";
import {
  BookingFault,
  dayAfter,
  dayInBangkok,
} from "../../server/booking-rules";

const reply = (data: object, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const result = (row: BookingRecord, admin = false) =>
  reply({ ref: row.ref, status: row.status, row: receipt(row, admin) });
function changed(row: BookingRecord, admin = false) {
  // The committed reservation contains the durable event. The cron worker can
  // pick it up if this best-effort dispatch does not complete.
  if (process.env.VERCEL_ENV === "production") {
    after(async () => {
      try {
        const { processNotifications } =
          await import("../../server/notifications");
        await processNotifications(new Date(), row.ref);
      } catch {
        console.error("Booking notification pending worker retry");
      }
    });
  }
  return result(row, admin);
}
const staffOnly = new Set([
  "adminList",
  "adminQuote",
  "adminBook",
  "cancel",
  "decline",
  "reschedule",
  "block",
  "unblock",
  "departure",
]);
const bodySchema = z.looseObject({ action: z.string().min(1).max(32) });

export async function POST(req: NextRequest) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return reply({ error: "INVALID" }, 415);
  if (req.headers.get("sec-fetch-site") === "cross-site")
    return reply({ error: "FORBIDDEN" }, 403);
  if (Number(req.headers.get("content-length")) > 16000)
    return reply({ error: "INVALID" }, 413);
  try {
    const data = bodySchema.parse(await req.json().catch(() => null));
    if (data.environment !== undefined && data.environment !== environment)
      return reply({ error: "FORBIDDEN" }, 403);
    const { action } = data;
    const key = req.headers.get("Idempotency-Key") ?? data.key;
    if (staffOnly.has(action)) {
      const user = await staff(req);
      if (user?.role !== "admin") return reply({ error: "FORBIDDEN" }, 403);
      const id = user.id;
      switch (action) {
        case "adminList": {
          const { rows, blocks, closures, tours, pickups } =
            await reservations.operations();
          return reply({
            rows: rows.map((row) => receipt(row, true)),
            blocks,
            closures,
            tours,
            pickups,
          });
        }
        case "adminQuote":
          return reply(await reservations.quote("admin:" + id, data, "ADMIN"));
        case "adminBook":
          return changed(
            await reservations.book(
              "admin:" + id,
              { ...data, key },
              "ADMIN",
              id,
            ),
            true,
          );
        case "cancel":
          return changed(
            await reservations.cancel(data.ref, id, data.reason),
            true,
          );
        case "decline":
          return reply(await reservations.decline(data.ref, id));
        case "reschedule":
          return changed(
            await reservations.reschedule({ ...data, key }, id),
            true,
          );
        case "block":
          return reply(await reservations.block(data, id));
        case "unblock":
          return reply(await reservations.unblock(data.id, id));
        case "departure":
          return reply(await reservations.departure(data, id));
      }
    }
    const owner = await guestId(req);
    if (action === "list") {
      const rows = owner
        ? (await guestRows(owner)).map((row) => receipt(row))
        : [];
      const response = reply({ rows });
      if (!owner)
        response.cookies.set("tourGuest", await guestToken(randomUUID()), {
          httpOnly: true,
          secure: secureRequest(req.nextUrl.protocol),
          sameSite: "lax",
          path: "/",
          maxAge: lifetime.passenger,
        });
      return response;
    }
    if (action === "availabilityBatch")
      return reply(await reservations.availabilityBatch(data));
    if (action === "availability")
      return reply(
        await preview({
          ...data,
          date: data.date ?? dayAfter(dayInBangkok(new Date())),
          extra: data.extra ?? false,
        }),
      );
    if (!owner) return reply({ error: "SESSION" }, 401);
    if (action === "lookup")
      return result(await authorizedBooking(owner, data.ref));
    if (action === "quote") {
      if (!(await rateLimit("quotes:" + owner, 100, 60)))
        return reply({ error: "LIMIT" }, 429);
      return reply(await reservations.quote(owner, data));
    }
    if (action === "book")
      return changed(await reservations.book(owner, { ...data, key }, "WEB"));
    if (action === "notificationLocale")
      return result(
        await reservations.notificationLocale(
          await authorizedBooking(owner, data.ref),
          data.locale,
        ),
      );
    if (action === "requestChange")
      return reply(
        await reservations.requestChange(
          await authorizedBooking(owner, data.ref),
          data,
        ),
      );
    return reply({ error: "INVALID" }, 400);
  } catch (error) {
    if (error instanceof z.ZodError) return reply({ error: "INVALID" }, 400);
    if (error instanceof BookingFault)
      return reply({ error: error.code, ...error.details }, error.status);
    return reply({ error: "OFFLINE" }, 503);
  }
}
