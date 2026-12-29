import { createHash } from "node:crypto";
import { Binary } from "mongodb";
import sharp from "sharp";
import type { NextRequest } from "next/server";
import { staff, rateLimit } from "../../server/auth";
import { tourImages } from "../../server/tour-images";
import { reserveImage } from "../../server/storage";

import { photoBytes, photoRequestBytes } from "../../upload-limits";
const failed = (status: number) =>
  Response.json(
    { error: status === 403 ? "FORBIDDEN" : "UPLOAD_FAILED" },
    { status },
  );
export async function POST(request: NextRequest) {
  if (
    request.headers.get("x-ttb-upload") !== "1" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return failed(403);
  const user = await staff(request);
  if (user?.role !== "admin") return failed(403);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;"))
    return failed(415);
  if (Number(request.headers.get("content-length")) > photoRequestBytes)
    return failed(413);
  if (!(await rateLimit("tour-image:" + user.id, 60, 60))) return failed(429);
  let data: Buffer;
  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File) || !file.size) return failed(400);
    if (file.size > photoBytes) return failed(413);
    const source = sharp(Buffer.from(await file.arrayBuffer()), {
      limitInputPixels: 24_000_000,
      failOn: "error",
    });
    const { format, pages } = await source.metadata();
    if (!["jpeg", "png", "webp"].includes(format) || (pages ?? 1) !== 1)
      return failed(415);
    data = await source
      .rotate()
      .resize(1440, 1080, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    if (data.length > 384 * 1024)
      data = await source
        .resize(1024, 768, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 72 })
        .toBuffer();
    if (data.length > 384 * 1024) return failed(413);
  } catch {
    return failed(400);
  }
  const id = createHash("sha256").update(data).digest("hex");
  if (!(await tourImages.findOne({ _id: id }, { projection: { _id: 1 } }))) {
    const status = await reserveImage(id, data.length);
    if (status !== 200) return failed(status);
  }
  await tourImages.updateOne(
    { _id: id },
    {
      $setOnInsert: {
        data: new Binary(data),
        createdAt: new Date(),
        actor: user.id,
      },
    },
    { upsert: true },
  );
  return Response.json(
    { image: "/api/tour-images/" + id },
    { headers: { "Cache-Control": "no-store" } },
  );
}
