import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { MongoServerError, MongoServerSelectionError } from "mongodb";

test("Vercel uses pnpm for installation and build without passing cache-dir to npm", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(config.installCommand, "pnpm install --frozen-lockfile");
  assert.equal(config.buildCommand, "pnpm run build:vercel");
});

test("server chooses deployment identity independently of client data", async () => {
  const { appEnvironment } = await import("../app/server/hosting.ts");
  assert.equal(appEnvironment({ VERCEL_ENV: "production" }), "Production");
  assert.equal(appEnvironment({ VERCEL_ENV: "preview" }), "UAT");
  assert.equal(
    appEnvironment({
      MONGODB_URI: "mongodb+srv://cluster.example.invalid/timetourbkk",
    }),
    "Production",
  );
  assert.equal(
    appEnvironment({ MONGODB_URI: "mongodb://localhost:27017/test_db" }),
    "UAT",
  );
});

test("connection failures are reported without logging credentials or hostnames", async () => {
  const { databaseIssue } = await import("../app/server/mongo-config.ts");
  assert.equal(
    databaseIssue(
      new MongoServerError({ message: "private password", code: 18 }),
    ),
    "authentication",
  );
  assert.equal(
    databaseIssue(
      new MongoServerError({ message: "private password", code: 13 }),
    ),
    "permissions",
  );
  assert.equal(
    databaseIssue(new MongoServerSelectionError("private hostname", {})),
    "server-selection",
  );
  assert.equal(databaseIssue(new Error("sensitive details")), "unavailable");
});

test(
  "the next settings read can recover after a failed connection and logs no secrets",
  { skip: !process.env.PLATFORM_TEST_URI },
  async (t) => {
    const uri = new URL(process.env.PLATFORM_TEST_URI);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname));
    const name = "test_connect_" + randomUUID().replaceAll("-", "");
    uri.pathname = "/" + name;
    process.env.MONGODB_URI = uri.href;
    const { client, db } = await import("../app/server/db.ts");
    assert.equal(db.databaseName, name);
    t.after(async () => {
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    const { getPublicConfig } = await import("../app/server/settings.ts");
    const realConnect = client.connect.bind(client);
    await realConnect();
    let tries = 0;
    t.mock.method(client, "connect", async () => {
      if (++tries === 1)
        throw new MongoServerError({ message: "sensitive details", code: 18 });
      return realConnect();
    });
    const logs = [];
    t.mock.method(console, "error", (...args) => logs.push(args.join(" ")));
    assert.equal((await getPublicConfig()).offline, true);
    assert.equal((await getPublicConfig()).offline, false);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /authentication/);
    assert.doesNotMatch(logs[0], /sensitive details/);
  },
);
