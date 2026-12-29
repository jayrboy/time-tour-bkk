import type { NextRequest } from "next/server";
import { z } from "zod";
import { guestId, rateLimit } from "../../server/auth";
import { refSchema } from "../../server/booking-rules";
import {
  eligibleReviews,
  listReviews,
  publishReview,
  ReviewError,
} from "../../server/reviews";

import { photoRequestBytes } from "../../upload-limits";
const respond = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (status: number, error = "INVALID") => respond({ error }, status);
export async function GET(req: NextRequest) {
  const page = z.coerce
    .number()
    .int()
    .min(0)
    .max(10000)
    .safeParse(req.nextUrl.searchParams.get("page") ?? 0);
  if (!page.success) return fail(400);
  try {
    return respond(await listReviews(page.data));
  } catch {
    return fail(503, "OFFLINE");
  }
}

export async function POST(req: NextRequest) {
  if (
    req.headers.get("x-ttb-review") !== "1" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return fail(403);
  const guest = await guestId(req);
  if (!guest) return fail(401, "INELIGIBLE");
  try {
    const type = req.headers.get("content-type")?.split(";")[0];
    const length = Number(req.headers.get("content-length"));
    if (type === "application/json") {
      if (length > 32768) return fail(413);
      if (!(await rateLimit("review-check:" + guest, 60, 60)))
        return fail(429, "LIMIT");
      const refs = z
        .array(refSchema)
        .max(500)
        .safeParse(await req.json().catch(() => null));
      if (!refs.success) return fail(400);
      return respond({ eligible: await eligibleReviews(guest, refs.data) });
    }
    if (type !== "multipart/form-data") return fail(415);
    if (length > photoRequestBytes) return fail(413, "PHOTO");
    if (!(await rateLimit("review:" + guest, 12, 60)))
      return fail(429, "LIMIT");
    const form = await req.formData().catch(() => null);
    if (!form) return fail(400);
    await publishReview(guest, form);
    return respond({ ok: true }, 201);
  } catch (error) {
    if (error instanceof ReviewError) return fail(error.status, error.message);
    return fail(503, "OFFLINE");
  }
}
