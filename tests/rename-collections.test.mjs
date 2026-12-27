import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { BSON, MongoClient } from "mongodb";
import {
  collectionNames,
  renameCollections,
  verifyBackup,
} from "../scripts/rename-collections.mjs";

test("rename allowlist and database guard", async () => {
  assert.equal(Object.keys(collectionNames).length, 16);
  assert.equal(new Set(Object.values(collectionNames)).size, 16);
  await assert.rejects(
    renameCollections({ databaseName: "unexpected" }),
    /database/i,
  );
});

// Opt in explicitly. Never use application connection settings or external hosts.
const port = process.env.RENAME_TEST_PORT;
test(
  "local-only dry run, collision checks, verified encrypted copy, rename and retry",
  { skip: !port },
  async (t) => {
    assert.match(port, /^\d{1,5}$/);
    const client = new MongoClient(
      "mongodb://127.0.0.1:" + port + "/?directConnection=true",
      { serverSelectionTimeoutMS: 3000 },
    );
    const db = client.db("test_rename_" + randomUUID().replaceAll("-", ""));
    const base = resolve(tmpdir());
    const backupDir = await mkdtemp(join(base, "ttb-rename-test-"));
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
        if (
          dirname(backupDir) === base &&
          basename(backupDir).startsWith("ttb-rename-test-")
        )
          await rm(backupDir, { recursive: true, force: true });
      }
    });
    const logs = [];
    const options = { backupDir, log: (line) => logs.push(line) };
    const apply = () => renameCollections(db, { ...options, apply: true });
    await db.createCollection("uatUnexpected");
    await assert.rejects(apply(), /unknown/i);
    await db.collection("uatUnexpected").rename("untouched");
    await db.createCollection("uatAccess");
    await db.createCollection("access");
    await assert.rejects(apply(), /collision/i);
    await db.collection("access").rename("uatNews");
    const row = {
      _id: new BSON.ObjectId(),
      when: new Date(),
      secret: randomUUID(),
      large: BSON.Long.fromString("9007199254740995"),
      amount: BSON.Decimal128.fromString("12.30"),
      binary: new BSON.Binary(Buffer.from([0, 123, 255])),
      numeric: new BSON.Double(1),
    };
    await db.collection("uatAccess").insertOne(row);
    await db
      .collection("uatAccess")
      .createIndex({ secret: 1 }, { unique: true });
    await db.collection("untouched").insertOne({ name: "keep" });
    await renameCollections(db, options);
    assert.deepEqual(await readdir(backupDir), []);
    assert.equal(await db.collection("uatAccess").countDocuments(), 1);
    const { backup } = await apply();
    assert.equal(await db.collection("access").countDocuments(), 1);
    assert.equal(
      (await db.collection("access").indexes()).find(
        (i) => i.name === "secret_1",
      ).unique,
      true,
    );
    assert.equal(await db.collection("untouched").countDocuments(), 1);
    assert.deepEqual(
      (await db.listCollections().toArray()).map((c) => c.name).sort(),
      ["access", "news", "untouched"],
    );
    const saved = new Map();
    await verifyBackup(backup, (entry) => saved.set(entry.name, entry));
    assert.deepEqual(saved.get("uatNews").documents, []);
    assert.equal(saved.get("uatAccess").indexes.length, 2);
    assert.equal(saved.get("untouched").documents.length, 1);
    const copy = saved.get("uatAccess").documents[0];
    assert.equal(
      BSON.EJSON.stringify(copy, { relaxed: false }),
      BSON.EJSON.stringify(row, { relaxed: false }),
    );
    assert.equal(logs.join("\n").includes(row.secret), false);
    assert.equal((await apply()).backup, undefined);
    const file = join(backup, "0.gcm");
    const bytes = await readFile(file);
    assert.equal(bytes.includes(row.secret), false);
    bytes[bytes.length - 1] ^= 1;
    await writeFile(file, bytes);
    await assert.rejects(verifyBackup(backup));
  },
);
