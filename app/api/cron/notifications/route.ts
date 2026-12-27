import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const digest = (value: string) => createHash("sha256").update(value).digest();
const reply = (status: number) =>
  Response.json(
    { ok: status === 200 },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );

export async function GET(request: Request) {
  // Next.js also routes HEAD to GET by default. Only an actual GET may run jobs.
  if (request.method !== "GET") return reply(405);
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return reply(503);
  const supplied = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(supplied), digest("Bearer " + secret)))
    return reply(401);

  try {
    const { processNotifications } =
      await import("../../../server/notifications");
    await processNotifications();
    return reply(200);
  } catch {
    return reply(503);
  }
}
