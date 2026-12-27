import { getPublicConfig } from "../../server/settings";
export async function GET() {
  return Response.json(await getPublicConfig(), {
    headers: { "Cache-Control": "no-store" },
  });
}
