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

// Multipart posts can arrive without Content-Length. Enforce the same limit
// while reading so a public upload cannot buffer an arbitrarily large body.
async function readForm(req: NextRequest) {
  if (!req.body) return null;
  let size = 0;
  const bounded = req.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > photoRequestBytes) throw new ReviewError(413, "PHOTO");
        controller.enqueue(chunk);
      },
    }),
  );
  try {
    return await new Response(bounded, { headers: req.headers }).formData();
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    return null;
  }
}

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
  try {
    const type = req.headers.get("content-type")?.split(";")[0];
    const length = Number(req.headers.get("content-length"));
    if (type === "application/json") {
      if (!guest) return fail(401, "INELIGIBLE");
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
    if (!(await rateLimit("review:" + (guest ?? "anonymous"), 12, 60)))
      return fail(429, "LIMIT");
    const form = await readForm(req);
    if (!form) return fail(400);
    if (!guest && !form.has("email")) return fail(401, "INELIGIBLE");
    await publishReview(guest, form);
    return respond({ ok: true }, 201);
  } catch (error) {
    if (error instanceof ReviewError) return fail(error.status, error.message);
    return fail(503, "OFFLINE");
  }
}
