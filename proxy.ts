import { NextRequest, NextResponse } from "next/server";
import { photoRequestBytes } from "./app/upload-limits";
import { secureRequest } from "./app/server/hosting";

export function proxy(request: NextRequest) {
  const url = request.nextUrl;
  if (url.pathname.startsWith("/api/")) {
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const origin = request.headers.get("origin");
      const site = request.headers.get("sec-fetch-site");
      const expected =
        (secureRequest(url.protocol) ? "https://" : "http://") +
        request.headers.get("host");
      if (
        (origin && origin !== expected) ||
        (site && site !== "same-origin" && site !== "none")
      )
        return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
      const photo =
        request.method === "POST" &&
        request.headers
          .get("content-type")
          ?.startsWith("multipart/form-data;") &&
        ((url.pathname === "/api/reviews" &&
          request.headers.get("x-ttb-review") === "1") ||
          (url.pathname === "/api/tour-images" &&
            request.headers.get("x-ttb-upload") === "1"));
      if (
        Number(request.headers.get("content-length")) >
        (photo ? photoRequestBytes : 160000)
      )
        return NextResponse.json({ error: "INVALID" }, { status: 413 });
    }
    return NextResponse.next();
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'nonce-" +
      nonce +
      "' 'strict-dynamic'" +
      (dev ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "connect-src 'self'" + (dev ? " ws: wss:" : ""),
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:webp|jpg|svg|png|ico)$).*)",
  ],
};
