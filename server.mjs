import { createServer } from "node:http";
import { parseArgs } from "node:util";
import next from "next";
import onHeaders from "on-headers";
import securityHeaders from "./security-headers.json" with { type: "json" };

const { values } = parseArgs({
  options: {
    port: { type: "string", short: "p", default: process.env.PORT || "3000" },
    hostname: {
      type: "string",
      short: "H",
      default: process.env.TTB_HOST || "127.0.0.1",
    },
  },
});
const port = Number(values.port);
const hostname = values.hostname;
const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();
await app.prepare();

// Next adds its cache metadata after Proxy runs. Filter at the HTTP boundary.
function publicHeaders() {
  // Redirects can finish before Next's configured headers are applied.
  for (const { key, value } of securityHeaders) this.setHeader(key, value);
  for (const name of this.getHeaderNames()) {
    if (
      /^(?:x-powered-by|server|x-nextjs-.*|x-middleware-.*|x-nonce)$/i.test(
        name,
      )
    )
      this.removeHeader(name);
  }
  // Keep response variants isolated even after omitting router-specific keys.
  if (/next-router|\brsc\b/i.test(String(this.getHeader("vary")))) {
    this.setHeader("Vary", "*");
    this.setHeader("Cache-Control", "private, no-store");
  }
  if (String(this.getHeader("link")).includes("/_next/"))
    this.removeHeader("link");
}
const server = createServer(async (req, res) => {
  onHeaders(res, publicHeaders);
  try {
    await handle(req, res);
  } catch {
    if (!res.headersSent) {
      res.writeHead(500, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
    }
    res.end("Request failed");
  }
});
server.listen(port, hostname, () =>
  console.log("TimeTourBKK listening at http://" + hostname + ":" + port),
);
