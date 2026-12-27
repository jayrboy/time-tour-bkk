import { NextRequest, NextResponse } from "next/server";
import { settings } from "../../server/settings";
import { readSign } from "../../server/signs";
import { signTarget } from "../../platform";
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  const th = req.cookies.get("language")?.value === "th";
  const [sign, s] = await Promise.all([readSign(code), settings()]);
  const path =
    sign &&
    s.qr &&
    signTarget(
      sign,
      s.tours.map((t) => t.active),
      s.chat,
    );
  if (path)
    return new NextResponse(null, {
      status: 307,
      headers: { Location: path, "Cache-Control": "no-store" },
    });
  const title = th
    ? "ป้ายนี้หมดอายุหรือปิดให้บริการแล้ว"
    : "This sign is expired or unavailable";
  return new Response(
    `<!doctype html><html lang="${th ? "th" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TimeTourBKK</title><main style="margin:12vw auto;max-width:480px;font:18px system-ui;color:#164339;padding:24px">TimeTourBKK<h1>${title}</h1><a href="/tours">${th ? "ดูทัวร์ที่เปิดจอง" : "Explore available tours"}</a> ${s.chat ? '<p><a href="/chat">' + (th ? "ติดต่อเจ้าหน้าที่" : "Contact staff") + "</a></p>" : ""}</main></html>`,
    {
      status: 410,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}
