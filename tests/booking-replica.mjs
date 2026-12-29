// Run with node tests/booking-replica.mjs and a local mongod on PATH (or MONGOD_BIN).
// The temporary server only listens on loopback. It never uses application data.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve, join, dirname, basename } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MongoClient } from "mongodb";

const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
probe.close();
await once(probe, "close");
const base = resolve(tmpdir());
const folder = await mkdtemp(join(base, "ttb-test-rs-"));
const mongod = spawn(
  process.env.MONGOD_BIN || "mongod",
  [
    "--replSet",
    "ttbTest",
    "--bind_ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--dbpath",
    folder,
    "--oplogSize",
    "64",
    "--wiredTigerCacheSizeGB",
    "0.25",
    "--logpath",
    join(folder, "mongod.log"),
  ],
  { windowsHide: true, stdio: "ignore" },
);
const ended = once(mongod, "exit");
ended.catch(() => {});
const uri = "mongodb://127.0.0.1:" + port + "/";
const client = new MongoClient(uri + "?directConnection=true", {
  serverSelectionTimeoutMS: 12000,
});
try {
  await once(mongod, "spawn");
  const admin = client.db("admin");
  await admin.command({
    replSetInitiate: {
      _id: "ttbTest",
      members: [{ _id: 0, host: "127.0.0.1:" + port }],
    },
  });
  const timeout = Date.now() + 20000;
  while (!(await admin.command({ hello: 1 })).isWritablePrimary) {
    if (Date.now() > timeout) throw Error("No primary elected");
    await delay(100);
  }
  const testUri = uri + "?replicaSet=ttbTest";
  const suite = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "--test",
      "tests/booking.test.mjs",
      "tests/catalog.test.mjs",
      "tests/log-maintenance.test.mjs",
      "tests/reviews.test.mjs",
    ],
    {
      env: {
        ...process.env,
        BOOKING_TEST_URI: testUri,
        PLATFORM_TEST_URI: testUri,
        REVIEW_TEST_URI: testUri,
      },
      stdio: "inherit",
      windowsHide: true,
    },
  );
  const [code] = await once(suite, "exit");
  process.exitCode = code ?? 1;
} finally {
  if (mongod.pid && mongod.exitCode === null) {
    await client
      .db("admin")
      .command({ shutdown: 1, force: true, timeoutSecs: 1 })
      .catch(() => {});
    const timer = setTimeout(() => mongod.kill(), 10000);
    await ended;
    clearTimeout(timer);
  }
  await client.close();
  if (
    dirname(resolve(folder)) === base &&
    basename(folder).startsWith("ttb-test-rs-")
  )
    await rm(folder, { recursive: true, maxRetries: 5, retryDelay: 200 });
}
