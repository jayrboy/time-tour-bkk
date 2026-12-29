import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Db } from "mongodb";

type AdminCredential = {
  _id: string;
  role: "admin";
  enabled: boolean;
  passwordHash: string;
  credentialVersion: string;
  createdAt: Date;
  updatedAt: Date;
};

// A new random salt also identifies which credential authorized a session.
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export async function createCredential(password: string) {
  if (!password?.trim() || password.length < 12 || password.length > 160)
    throw Error("INVALID");
  const credentialVersion = randomBytes(16).toString("hex");
  const hash = await derive(password, credentialVersion);
  return {
    credentialVersion,
    passwordHash: "scrypt-v1$" + hash.toString("hex"),
  };
}

export async function verifyCredential(
  row: { credentialVersion?: string; passwordHash?: string } | null,
  password: string,
) {
  if (
    !row?.credentialVersion ||
    !row.passwordHash ||
    !/^[0-9a-f]{32}$/.test(row.credentialVersion) ||
    !/^scrypt-v1\$[0-9a-f]{128}$/.test(row.passwordHash)
  )
    return null;
  const expected = Buffer.from(row.passwordHash.split("$")[1], "hex");
  const provided = await derive(password, row.credentialVersion);
  return timingSafeEqual(expected, provided) ? row.credentialVersion : null;
}

export async function verifyAdmin(db: Db, password: string) {
  const row = await db.collection<AdminCredential>("access").findOne(
    {
      _id: "admin",
      role: "admin",
      enabled: true,
      deletedAt: { $exists: false },
    },
    { projection: { passwordHash: 1, credentialVersion: 1 } },
  );
  return verifyCredential(row, password);
}

export async function seedAdmin(db: Db, password: string, rotate = false) {
  if (!password?.trim() || password.length < 12 || password.length > 160)
    throw Error("TTB_ADMIN_PASSWORD must contain 12 to 160 characters.");
  const access = db.collection<AdminCredential>("access");
  const id = { _id: "admin" };
  if (!rotate && (await access.findOne(id, { projection: { _id: 1 } })))
    return "unchanged";
  const credentials = {
    ...(await createCredential(password)),
    updatedAt: new Date(),
  };
  const { credentialVersion } = credentials;
  const now = new Date();
  const profile = { role: "admin" as const, enabled: true, createdAt: now };
  const result = await access.updateOne(
    id,
    rotate
      ? { $set: credentials, $setOnInsert: profile }
      : { $setOnInsert: { ...profile, ...credentials } },
    { upsert: true },
  );
  if (!result.upsertedCount && !result.modifiedCount) return "unchanged";
  // Version checks also invalidate sessions created concurrently with a password change.
  await db
    .collection("staffSessions")
    .deleteMany({ id: "admin", credentialVersion: { $ne: credentialVersion } });
  return result.upsertedCount ? "created" : "rotated";
}
