import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "./db";
import { environment } from "./hosting";
import { verifyAdmin } from "./admin-credentials";
import type { Account, Role } from "../platform";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

type Audience = "passenger" | "staff";
const issuer = "TimeTourBKK:" + environment;
export const lifetime = { passenger: 30 * 86400, staff: 8 * 3600 };
function signingKey() {
  const key = process.env.TTB_JWT_SECRET;
  if (!key || key.length < 32) throw Error("Missing session configuration");
  return new TextEncoder().encode(key);
}
function sign(subject: string, audience: Audience) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + lifetime[audience])
    .sign(signingKey());
}
async function verify(token: string | undefined, audience: Audience) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      issuer,
      audience,
      algorithms: ["HS256"],
      typ: "JWT",
      requiredClaims: ["exp", "iat", "sub"],
      maxTokenAge: lifetime[audience],
    });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}
export const guestToken = (owner: string) => sign(owner, "passenger");
export const staffToken = (sessionId: string) => sign(sessionId, "staff");
export async function guestId(req: NextRequest) {
  const sub = await verify(req.cookies.get("tourGuest")?.value, "passenger");
  return z.uuid().safeParse(sub).data ?? null;
}
export const accounts: Record<string, Role> = {
  admin: "admin",
  staff: "staff",
  staff2: "staff",
  developer: "developer",
  viewer: "viewer",
};
const sessions = db.collection<{
  _id: string;
  id: string;
  expiresAt: Date;
  credentialVersion?: string;
}>("staffSessions");
const access = db.collection<{
  _id: string;
  role: Role;
  enabled: boolean;
  credentialVersion?: string;
}>("access");
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export async function grants(owner: string): Promise<string[]> {
  return db
    .collection("guestGrants")
    .distinct("ref", { owner, expiresAt: { $gt: new Date() } });
}
export async function rateLimit(scope: string, limit: number, seconds: number) {
  await db.client.connect();
  const now = Date.now();
  const bucket = db.collection<{ _id: string; n: number; expiresAt: Date }>(
    "limits",
  );
  await bucket.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const counter = await bucket.findOneAndUpdate(
    { _id: digest(scope + ":" + Math.floor(now / (seconds * 1000))) },
    {
      $inc: { n: 1 },
      $setOnInsert: { expiresAt: new Date(now + seconds * 1000) },
    },
    { upsert: true, returnDocument: "after" },
  );
  return !!counter && counter.n <= limit;
}
async function account(id: string): Promise<Account | null> {
  if (!Object.hasOwn(accounts, id)) return null;
  const user = await access.findOne(
    { _id: id },
    { projection: { role: 1, enabled: 1 } },
  );
  if (id === "admin" && user?.role !== "admin") return null;
  return user && !user.enabled
    ? null
    : { id, role: user?.role ?? accounts[id] };
}
export async function users() {
  return Promise.all(
    Object.keys(accounts).map(
      async (id) =>
        (await account(id)) ?? { id, role: accounts[id], disabled: true },
    ),
  );
}
export async function setRole(id: string, role: Role, enabled: boolean) {
  if (id === "admin" || !Object.hasOwn(accounts, id)) throw Error("INVALID");
  await access.updateOne(
    { _id: id },
    { $set: { role, enabled } },
    { upsert: true },
  );
  await sessions.deleteMany({ id });
}
export async function login(id: string, password: string) {
  if (
    !Object.hasOwn(accounts, id) ||
    !(await rateLimit("login:" + id, 15, 300))
  )
    return null;
  let credentialVersion;
  if (id === "admin") {
    credentialVersion = await verifyAdmin(db, password);
    if (!credentialVersion) return null;
  } else {
    const expected = process.env["TTB_" + id.toUpperCase() + "_PASSWORD"];
    if (
      !expected ||
      !timingSafeEqual(
        Buffer.from(digest(expected)),
        Buffer.from(digest(password)),
      ) ||
      !(await account(id))
    )
      return null;
  }
  const token = randomBytes(32).toString("hex");
  await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await sessions.insertOne({
    _id: digest(token),
    id,
    ...(credentialVersion ? { credentialVersion } : {}),
    expiresAt: new Date(Date.now() + lifetime.staff * 1000),
  });
  return staffToken(token);
}
async function sessionKey(req: NextRequest) {
  const id = await verify(req.cookies.get("ttbStaff")?.value, "staff");
  return id ? digest(id) : null;
}
export async function staff(req: NextRequest) {
  const key = await sessionKey(req);
  if (!key) return null;
  await db.client.connect();
  const session = await sessions.findOne({
    _id: key,
    expiresAt: { $gt: new Date() },
  });
  if (!session) return null;
  if (session.id !== "admin") return account(session.id);
  if (!session.credentialVersion) return null;
  const active = await access.findOne(
    {
      _id: "admin",
      role: "admin",
      enabled: true,
      credentialVersion: session.credentialVersion,
    },
    { projection: { _id: 1 } },
  );
  return active ? { id: "admin", role: "admin" as const } : null;
}
export async function logout(req: NextRequest) {
  const key = await sessionKey(req);
  if (key) await sessions.deleteOne({ _id: key });
}
