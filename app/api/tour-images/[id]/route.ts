import { tourImages } from "../../../server/tour-images";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[0-9a-f]{64}$/.test(id)) return new Response(null, { status: 404 });
  const row = await tourImages.findOne(
    { _id: id },
    { projection: { data: 1 } },
  );
  if (!row) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(row.data.value()), {
    headers: {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
