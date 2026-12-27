// Stop application writes and scheduled workers before --apply. MongoDB renames
// one namespace at a time. A dry run can safely be repeated after a partial run.
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { BSON } from "mongodb";
import { createClient, databaseFor } from "../app/server/mongo-config.ts";

export const collectionNames = Object.freeze({
  uatAccess: "access",
  uatStaffSessions: "staffSessions",
  uatLimits: "limits",
  uatMigrations: "migrations",
  uatReservations: "reservations",
  uatQuotes: "quotes",
  uatVehicles: "vehicles",
  uatBookings: "bookings",
  uatConfigVersions: "configVersions",
  uatDrafts: "drafts",
  uatDeliveries: "deliveries",
  uatReads: "reads",
  uatNews: "news",
  uatSigns: "signs",
  uatCodes: "codes",
  uatVerificationMailbox: "verificationMailbox",
});
const encode = (value) => BSON.EJSON.stringify(value, { relaxed: false });
const decode = (text) => BSON.EJSON.parse(text, { relaxed: false });
const fingerprint = (value) =>
  createHash("sha256").update(encode(value)).digest("hex");
const exclusive = { flag: "wx", mode: 0o600 };
const bsonOptions = {
  promoteValues: false,
  promoteLongs: false,
  bsonRegExp: true,
};
class Stop extends Error {}

async function inventory(db) {
  const definitions = (await db.listCollections().toArray())
    .filter((c) => !c.name.startsWith("system."))
    .sort((a, b) => a.name.localeCompare(b.name));
  const names = new Set(definitions.map((c) => c.name));
  for (const { name, type } of definitions) {
    if (/^uat/i.test(name) && !Object.hasOwn(collectionNames, name))
      throw new Stop("Unknown UAT collection " + JSON.stringify(name));
    if (type !== "collection")
      throw new Stop("Unsupported collection " + JSON.stringify(name));
    if (
      Object.hasOwn(collectionNames, name) &&
      names.has(collectionNames[name])
    )
      throw new Stop("Name collision " + name + " -> " + collectionNames[name]);
  }
  return Promise.all(
    definitions.map(async ({ name, options, info }) => {
      const collection = db.collection(name);
      return {
        name,
        target: Object.hasOwn(collectionNames, name)
          ? collectionNames[name]
          : name,
        uuid: info?.uuid ?? null,
        options: options ?? {},
        count: await collection.countDocuments(),
        indexes: (await collection.listIndexes(bsonOptions).toArray()).sort(
          (a, b) => a.name.localeCompare(b.name),
        ),
      };
    }),
  );
}

// Each authenticated file is IV (12 bytes), tag (16 bytes), then ciphertext.
// Bind the filename as well so files cannot be swapped or omitted.
async function seal(dir, filename, key, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(filename));
  const body = Buffer.concat([
    cipher.update(encode(value), "utf8"),
    cipher.final(),
  ]);
  await writeFile(
    join(dir, filename),
    Buffer.concat([iv, cipher.getAuthTag(), body]),
    exclusive,
  );
}
async function unseal(dir, filename, key) {
  const bytes = await readFile(join(dir, filename));
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(filename));
  cipher.setAuthTag(bytes.subarray(12, 28));
  const text = Buffer.concat([
    cipher.update(bytes.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
  const decoded = decode(text);
  if (encode(decoded) !== text) throw new Stop("EJSON round trip mismatch");
  return decoded;
}

// Offline verification: node --import tsx scripts/rename-collections.mjs --verify <folder>
// Optionally pass a visitor from a trusted recovery program to read decrypted BSON
// documents, collection options and index specifications. No plaintext is written.
export async function verifyBackup(directory, visit) {
  const dir = resolve(directory);
  const key = await readFile(dir + ".key");
  const entries = await unseal(dir, "manifest.gcm", key);
  for (const [i, meta] of entries.entries()) {
    const item = await unseal(dir, i + ".gcm", key);
    if (
      item.name !== meta.name ||
      item.documents.length !== Number(meta.count) ||
      fingerprint(item) !== meta.digest
    )
      throw new Stop("Backup mismatch");
    if (visit) await visit(item);
  }
  return entries;
}

async function readCollection(db, meta) {
  const documents = await db
    .collection(meta.name)
    .find({}, bsonOptions)
    .sort({ _id: 1 })
    .toArray();
  if (documents.length !== meta.count)
    throw new Stop("Count changed for " + meta.name);
  return { ...meta, documents };
}
async function backupAll(db, entries, base, log) {
  const root = resolve(base);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(root, "timetourbkk-"));
  const key = randomBytes(32);
  await writeFile(dir + ".key", key, exclusive);
  log("Backup " + dir);
  log("Key file " + dir + ".key");
  const manifest = [];
  for (const [i, entry] of entries.entries()) {
    const item = await readCollection(db, entry);
    await seal(dir, i + ".gcm", key, item);
    manifest.push({
      name: entry.name,
      count: entry.count,
      digest: fingerprint(item),
    });
  }
  await seal(dir, "manifest.gcm", key, manifest);
  const verified = await verifyBackup(dir);
  if (encode(verified) !== encode(manifest))
    throw new Stop("Manifest mismatch");
  // Catch same-count edits as well as dropped, recreated or newly added collections.
  if (encode(await inventory(db)) !== encode(entries))
    throw new Stop("Inventory changed during backup");
  for (const [i, entry] of entries.entries())
    if (fingerprint(await readCollection(db, entry)) !== manifest[i].digest)
      throw new Stop("Data changed during backup for " + entry.name);
  return dir;
}

export async function renameCollections(
  db,
  { apply = false, backupDir = ".backups", log = console.log } = {},
) {
  const localTest =
    /^test_rename_[a-f0-9]{32}$/.test(db.databaseName) &&
    db.client.options.directConnection &&
    db.client.options.hosts.length === 1 &&
    db.client.options.hosts[0].host === "127.0.0.1";
  if (db.databaseName !== "timetourbkk" && !localTest)
    throw new Stop("Unexpected database");
  const entries = await inventory(db);
  const plan = entries.filter((item) => item.name !== item.target);
  for (const entry of entries)
    log(
      JSON.stringify(entry.name) +
        (entry.target === entry.name ? "" : " -> " + entry.target) +
        " records=" +
        entry.count +
        " indexes=" +
        entry.indexes.length,
    );
  log((apply ? "Apply" : "Dry run") + " collections=" + plan.length);
  if (!apply || !plan.length) return { plan };
  const backup = await backupAll(db, entries, backupDir, log);
  for (const item of plan) {
    await db.collection(item.name).rename(item.target, { dropTarget: false });
    log(item.name + " -> " + item.target);
  }
  const after = await inventory(db);
  if (after.length !== entries.length)
    throw new Stop("Final collection count mismatch");
  for (const old of entries) {
    const current = after.find((item) => item.name === old.target);
    if (!current || encode(current) !== encode({ ...old, name: old.target }))
      throw new Stop(
        "Final collection, count or index mismatch for " + old.target,
      );
  }
  log("Verified collections=" + after.length);
  return { plan, backup };
}

async function main() {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean", default: false },
      "backup-dir": { type: "string" },
      verify: { type: "string" },
    },
  });
  if (values.verify !== undefined) {
    if (!values.verify || values.apply || values["backup-dir"])
      throw new Stop("Use --verify <folder> alone");
    const entries = await verifyBackup(values.verify);
    for (const item of entries)
      console.log(JSON.stringify(item.name) + " records=" + Number(item.count));
    console.log("Verified " + resolve(values.verify));
    return;
  }
  const uri = process.env.MONGODB_URI;
  const client = createClient(uri, "remote");
  try {
    const db = databaseFor(client, uri);
    if (db.databaseName !== "timetourbkk")
      throw new Stop("Unexpected database");
    await renameCollections(db, {
      apply: values.apply,
      backupDir: values["backup-dir"],
    });
  } finally {
    await client.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(
      error instanceof Stop
        ? error.message
        : "Operation failed. Check credentials, permissions, storage and database state.",
    );
    process.exitCode = 1;
  });
