import assert from "node:assert/strict";
import test from "node:test";
const base = process.env.TEST_ROOT || "http://127.0.0.1:3000";
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname))
  throw Error("Only use the local server");
test("protect HTML, APIs, redirects, errors and static resources without advertising the runtime", async () => {
  const homepage = await (await fetch(base)).text();
  const script = homepage.match(/src="(\/_next\/static\/[^"]+\.js)"/)?.[1];
  assert.ok(script);
  for (const path of [
    script,
    "/",
    "/admin",
    "/api/public",
    "/api/notifications",
    "/q/retired-demo",
    "/q/ayutthaya-demo",
    "/tours",
    "/unknown-page",
    "/hero.webp",
    "/favicon.ico",
    "/_next/image?url=%2Fbangkok.jpg&w=640&q=75",
  ]) {
    const r = await fetch(base + path, { redirect: "manual" });
    const expected = {
      "/api/notifications": 405,
      "/q/retired-demo": 410,
      "/q/ayutthaya-demo": 307,
      "/tours": 307,
      "/unknown-page": 404,
    };
    assert.equal(r.status, expected[path] ?? 200, path);
    for (const [key, value] of r.headers) {
      assert.doesNotMatch(
        key,
        /^(server|x-powered-by|x-nextjs.*|x-middleware.*)$/i,
        path + " " + key,
      );
      assert.doesNotMatch(
        value,
        /next-router|next\.js|node\.js/i,
        path + " " + key,
      );
    }
    assert.equal(r.headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(r.headers.get("x-frame-options"), "DENY", path);
    await r.body?.cancel();
  }
});
test("fresh nonces, scripts restricted, cross-origin writes blocked", async () => {
  let prior;
  for (const path of ["/", "/", "/admin"]) {
    const r = await fetch(base + path);
    const csp = r.headers.get("content-security-policy");
    assert.ok(csp?.includes("frame-ancestors 'none'"));
    const scripts = csp
      .split(";")
      .find((d) => d.trim().startsWith("script-src"));
    assert.doesNotMatch(scripts, /unsafe-inline|unsafe-eval/);
    const nonce = scripts.match(/'nonce-([^']+)'/)[1];
    assert.notEqual(nonce, prior);
    assert.ok((await r.text()).includes('nonce="' + nonce + '"'));
    prior = nonce;
  }
  const denied = await fetch(base + "/api/trips", {
    method: "POST",
    headers: {
      origin: "https://other.invalid",
      "content-type": "application/json",
    },
    body: '{"action":"list"}',
  });
  assert.equal(denied.status, 403);
});
test("large multipart requests are limited to designated photo endpoints, with authentication intact", async () => {
  for (const [path, key, expected] of [
    ["/api/reviews", "x-ttb-review", 401],
    ["/api/tour-images", "x-ttb-upload", 403],
    ["/api/trips", "x-ttb-upload", 413],
    ["/api/reviews", "x-ttb-upload", 413],
  ]) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(220000)]), "test.jpg");
    const res = await fetch(base + path, {
      method: "POST",
      headers: { [key]: "1" },
      body: form,
    });
    assert.equal(res.status, expected, path + " " + key);
  }
});
