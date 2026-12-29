import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "./db";
import { auditAction } from "./audit";
import { environment } from "./hosting";
import { createCredential, verifyCredential } from "./admin-credentials";
import { roles, type Account, type Role } from "../platform";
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
export function signLogBackup(context: string) {
  return createHmac("sha256", signingKey())
    .update("TimeTourBKK:log-backup:v1:")
    .update(context)
    .digest("hex");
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
type Session = {
  _id: string;
  id: string;
  expiresAt: Date;
  credentialVersion?: string;
  sessionVersion?: string;
};
const sessions = db.collection<Session>("staffSessions");
const access = db.collection<{
  _id: string;
  role: Role;
  enabled: boolean;
  passwordHash?: string;
  displayName?: string;
  credentialVersion?: string;
  sessionVersion?: string;
  deletedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}>("access");
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export async function grants(owner: string): Promise<string[]> {
  return db
    .collection("guestGrants")
    .distinct("ref", { owner, expiresAt: { $gt: new Date() } });
}
const bucket = db.collection<{ _id: string; n: number; expiresAt: Date }>(
  "limits",
);
let bucketIndex: Promise<string> | undefined;
let sessionIndex: Promise<string> | undefined;
export async function rateLimit(scope: string, limit: number, seconds: number) {
  await db.client.connect();
  const now = Date.now();
  await (bucketIndex ??= bucket
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error) => {
      bucketIndex = undefined;
      throw error;
    }));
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
const reserved = new Set([
  "prototype",
  ...Object.getOwnPropertyNames(Object.prototype).map((k) => k.toLowerCase()),
]);
const identifier = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,39}$/)
  .refine((id) => !reserved.has(id));
const profile = {
  role: z.enum(roles),
  enabled: z.boolean(),
};
const base = {
  id: identifier,
  environment: z.literal(environment).optional(),
};
const passwordSchema = z
  .string()
  .min(12)
  .max(160)
  .refine((value) => !!value.trim());
const displayName = z
  .string()
  .trim()
  .max(80)
  .regex(/^[^\r\n]*$/);
const mutation = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("role"), ...profile }),
  z.strictObject({
    ...base,
    action: z.literal("createAccount"),
    ...profile,
    displayName: displayName.optional(),
    password: passwordSchema,
  }),
  z.strictObject({
    ...base,
    action: z.literal("updateAccount"),
    ...profile,
    displayName: displayName.optional(),
    password: passwordSchema.optional(),
  }),
  z.strictObject({ ...base, action: z.literal("deleteAccount") }),
]);

export async function users() {
  // Include the environment-backed accounts even before the first edit. A
  // tombstone must still be read so a deleted default account stays hidden.
  const rows = await access
    .find(
      {},
      {
        projection: { role: 1, enabled: 1, displayName: 1, deletedAt: 1 },
      },
    )
    .sort({ _id: 1 })
    .toArray();
  const byId = new Map(rows.map((row) => [row._id, row]));
  const ids = new Set([...Object.keys(accounts), ...byId.keys()]);
  const result: (Account & { disabled?: boolean; displayName?: string })[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (row?.deletedAt) continue;
    const disabled =
      (id === "admin" && row?.role !== "admin") || (row && !row.enabled);
    result.push({
      id,
      role: row?.role ?? accounts[id],
      ...(disabled ? { disabled: true } : {}),
      ...(row?.displayName ? { displayName: row.displayName } : {}),
    });
  }
  return result;
}

export async function changeAccount(actor: Account, input: unknown) {
  if (actor.role !== "admin") throw Error("FORBIDDEN");
  const data = mutation.parse(input);
  const { id } = data;
  const create = data.action === "createAccount";
  const builtin = Object.hasOwn(accounts, id);
  if (!create && (id === "admin" || id === actor.id)) throw Error("FORBIDDEN");
  if (!(await rateLimit("accounts:" + actor.id, 60, 300))) throw Error("LIMIT");
  const row = await access.findOne(
    { _id: id },
    { projection: { deletedAt: 1, sessionVersion: 1, role: 1 } },
  );
  if (create && (builtin || row)) throw Error("ACCOUNT_EXISTS");
  if (!create && (row?.deletedAt || (!row && !builtin))) throw Error("INVALID");
  const now = new Date();
  const sessionVersion = randomBytes(16).toString("hex");
  const changes =
    data.action === "deleteAccount"
      ? { role: row?.role ?? accounts[id], enabled: false, deletedAt: now }
      : {
          role: data.role,
          enabled: data.enabled,
          ...("displayName" in data ? { displayName: data.displayName } : {}),
          ...("password" in data && data.password !== undefined
            ? await createCredential(data.password)
            : {}),
        };
  try {
    if (!row) {
      await access.insertOne({
        _id: id,
        ...changes,
        createdAt: now,
        updatedAt: now,
        sessionVersion,
      });
    } else {
      // A concurrent password reset or deletion wins over this stale edit.
      const changed = await access.updateOne(
        {
          _id: id,
          deletedAt: { $exists: false },
          sessionVersion: row.sessionVersion ?? { $exists: false },
        },
        {
          $set: { ...changes, sessionVersion, updatedAt: now },
          ...(data.action === "deleteAccount"
            ? {
                $unset: {
                  passwordHash: "",
                  credentialVersion: "",
                  displayName: "",
                },
              }
            : {}),
        },
      );
      if (!changed.matchedCount) throw Error("STALE");
    }
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw Error(create ? "ACCOUNT_EXISTS" : "STALE");
    throw error;
  }
  // Authorization checks this version on every request, even if an old login
  // finishes after cleanup. Do not evict sessions for a newer revision.
  await sessions.deleteMany({
    id,
    sessionVersion: row?.sessionVersion ?? { $exists: false },
  });
  return id;
}

async function activeAccount(
  session: Pick<Session, "id" | "credentialVersion" | "sessionVersion">,
): Promise<Account | null> {
  const { id } = session;
  const row = await access.findOne(
    { _id: id },
    {
      projection: {
        role: 1,
        enabled: 1,
        deletedAt: 1,
        credentialVersion: 1,
        sessionVersion: 1,
      },
    },
  );
  if (
    row?.deletedAt ||
    (row && !row.enabled) ||
    row?.sessionVersion !== session.sessionVersion
  )
    return null;
  if (id === "admin" && (row?.role !== "admin" || !row.credentialVersion))
    return null;
  if (
    row?.credentialVersion &&
    row.credentialVersion !== session.credentialVersion
  )
    return null;
  if (!Object.hasOwn(accounts, id) && !row?.credentialVersion) return null;
  return { id, role: row?.role ?? accounts[id] };
}

export async function login(input: string, password: string) {
  const id = identifier.safeParse(input).data;
  if (!id || !password || password.length > 160) return null;
  await db.client.connect();
  const row = await access.findOne({ _id: id });
  const builtin = Object.hasOwn(accounts, id);
  if (
    row?.deletedAt ||
    (row && !row.enabled) ||
    (!builtin && !row) ||
    (id === "admin" && row?.role !== "admin")
  )
    return null;
  if (!(await rateLimit("login:" + id, 15, 300))) return null;
  // Only record an account identifier after it has been recognized and rate limited.
  const rejected = async () => {
    await auditAction(id, "login", { outcome: "failed", code: "CREDENTIALS" });
    return null;
  };
  if (
    id === "admin" ||
    !builtin ||
    row?.passwordHash ||
    row?.credentialVersion
  ) {
    if (!(await verifyCredential(row, password))) return rejected();
  } else {
    // Legacy env credentials are considered only for built-in accounts that
    // have never had a database password set.
    const expected = process.env["TTB_" + id.toUpperCase() + "_PASSWORD"];
    if (
      !expected ||
      !timingSafeEqual(
        Buffer.from(digest(expected)),
        Buffer.from(digest(password)),
      )
    )
      return rejected();
  }
  const { credentialVersion, sessionVersion } = row ?? {};
  const token = randomBytes(32).toString("hex");
  await (sessionIndex ??= sessions
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error) => {
      sessionIndex = undefined;
      throw error;
    }));
  const session = {
    _id: digest(token),
    id,
    ...(credentialVersion ? { credentialVersion } : {}),
    ...(sessionVersion ? { sessionVersion } : {}),
    expiresAt: new Date(Date.now() + lifetime.staff * 1000),
  };
  await sessions.insertOne(session);
  if (!(await activeAccount(session))) {
    await sessions.deleteOne({ _id: session._id });
    return null;
  }
  const signed = await staffToken(token);
  await auditAction(id, "login");
  return signed;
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
  return session ? activeAccount(session) : null;
}
export async function logout(req: NextRequest) {
  const key = await sessionKey(req);
  if (key) await sessions.deleteOne({ _id: key });
}
