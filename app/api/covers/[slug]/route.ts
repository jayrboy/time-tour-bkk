import { bundledCover } from "../../../tour-catalog";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const location = bundledCover("/api/covers/" + (await params).slug);
  if (!location) return new Response(null, { status: 404 });
  return new Response(null, { status: 308, headers: { Location: location } });
}
