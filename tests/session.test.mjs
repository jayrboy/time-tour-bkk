import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server.js";
import { decodeJwt } from "jose";
import { guestToken, staffToken, guestId } from "../app/server/auth.ts";
test("guest JWT has strict lifetime and audience; opaque or staff cookies are rejected", async () => {
  process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
  const id = randomUUID();
  const token = await guestToken(id);
  const check = (value) =>
    guestId(
      new NextRequest("http://localhost/", {
        headers: { cookie: "tourGuest=" + value },
      }),
    );
  const claims = decodeJwt(token);
  assert.equal(claims.exp - claims.iat, 30 * 86400);
  assert.equal(claims.aud, "passenger");
  assert.equal(await check(token), id);
  assert.equal(await check(await staffToken(id)), null);
  assert.equal(await check(id), null);
  process.env.TTB_JWT_SECRET = randomUUID() + randomUUID();
  assert.equal(await check(token), null);
});
