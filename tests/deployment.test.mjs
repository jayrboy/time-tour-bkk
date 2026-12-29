import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import {
  createClient,
  checkVercel,
  databaseFor,
} from "../app/server/mongo-config.ts";
import { isVercel, secureRequest } from "../app/server/hosting.ts";

const hosted = "mongodb+srv://db.example.invalid/timetourbkk";
test("Vercel accepts a named TLS database without connecting during build", async () => {
  for (const uri of [
    hosted,
    "mongodb://db1.example.invalid,db2.example.invalid/timetourbkk?tls=true",
  ]) {
    const client = createClient(uri, "remote");
    assert.equal(client.db().databaseName, "timetourbkk");
    assert.equal(client.options.tls, true);
    assert.equal(client.options.maxPoolSize, 3);
    assert.equal(client.options.minPoolSize, 0);
    assert.equal(client.options.maxConnecting, 1);
    assert.equal(client.options.waitQueueTimeoutMS, 3000);
    assert.equal(client.options.maxIdleTimeMS, 30000);
    await client.close();
  }
});
test("Atlas URIs without a database select timetourbkk without changing the login database", async () => {
  for (const uri of [
    "mongodb+srv://db.example.invalid/",
    "mongodb+srv://db.example.invalid?appName=Travel",
    "mongodb+srv://user:password@db.example.invalid/?authSource=admin",
  ]) {
    for (const target of ["remote", "app"]) {
      const client = createClient(uri, target);
      assert.equal(databaseFor(client, uri).databaseName, "timetourbkk");
      if (client.options.credentials)
        assert.equal(client.options.credentials.source, "admin");
      await client.close();
    }
  }
});
test("the deployment and remote seed reject absent, local, unverified and incorrect database targets", () => {
  for (const uri of [
    undefined,
    "",
    "mongodb://localhost:27017/timetourbkk?tls=true",
    "mongodb://127.0.0.1/timetourbkk?tls=true",
    "mongodb://[::1]/timetourbkk?tls=true",
    "mongodb://db1.example.invalid,localhost/timetourbkk?tls=true",
    "mongodb+srv://db.example.invalid/test",
    "mongodb+srv://db.example.invalid/other",
    hosted + "?tls=false",
    hosted + "?tlsInsecure=true",
    hosted + "?tlsAllowInvalidCertificates=true",
    hosted + "?tlsAllowInvalidHostnames=true",
    "mongodb://db.example.invalid/timetourbkk",
    "malformed-secret",
  ])
    assert.throws(
      () => createClient(uri, "remote"),
      (e) =>
        e.message.includes("MONGODB_URI") &&
        !e.message.includes("malformed-secret"),
    );
});
test("local seed is restricted to local timetourbkk, tests can still use isolated DBs", async () => {
  assert.throws(() => createClient(hosted, "local-seed"));
  assert.throws(() => createClient("mongodb://localhost/other", "local-seed"));
  const local = createClient(undefined, "local-seed");
  assert.equal(local.db().databaseName, "timetourbkk");
  await local.close();
  const isolated = createClient("mongodb://localhost/test_fixture", "app");
  assert.equal(isolated.db().databaseName, "test_fixture");
  assert.equal(databaseFor(isolated, undefined).databaseName, "test_fixture");
  await isolated.close();
});
test("hosted configuration checks secrets without relying on local passwords", async () => {
  const env = {
    MONGODB_URI: hosted,
    TTB_JWT_SECRET: randomBytes(48).toString("base64url"),
  };
  await checkVercel(env);
  await assert.rejects(
    checkVercel({ ...env, TTB_JWT_SECRET: "short" }),
    /TTB_JWT_SECRET/,
  );
  await assert.rejects(
    checkVercel({ ...env, CRON_SECRET: env.TTB_JWT_SECRET }),
    /CRON_SECRET/,
  );
  await assert.rejects(
    checkVercel({ ...env, CRON_SECRET: "short" }),
    /CRON_SECRET/,
  );
  await checkVercel({ ...env, CRON_SECRET: randomBytes(32).toString("hex") });
});
test("secure cookies and origin checks use HTTPS for Preview and Production, HTTP stays local", () => {
  assert.equal(isVercel({}), false);
  assert.equal(isVercel({ VERCEL: "1" }), true);
  assert.equal(isVercel({ VERCEL_ENV: "preview" }), true);
  assert.equal(isVercel({ VERCEL: "1", VERCEL_ENV: "development" }), false);
  assert.equal(secureRequest("http:", {}), false);
  assert.equal(secureRequest("https:", {}), true);
  assert.equal(secureRequest("http:", { VERCEL_ENV: "production" }), true);
});
