import assert from "node:assert/strict";
import test from "node:test";
import { prepareConnection } from "../app/admin/mongo-uri.ts";
import { createClient, databaseFor } from "../app/server/mongo-config.ts";

const host = "cluster.example.invalid";
const prefix = "mongodb+srv://user:example@" + host;
test("Atlas credentials round-trip through the driver without opening a socket", async () => {
  const username = "operator@example";
  const password = " บางกอก $:/?#[]@%+&= ";
  const result = prepareConnection({ host, username, password });
  assert.ok(result.uri);
  const client = createClient(result.uri, "remote");
  try {
    assert.equal(client.options.credentials.username, username);
    assert.equal(client.options.credentials.password, password);
    assert.equal(client.options.credentials.source, "admin");
    assert.equal(client.options.tls, true);
    assert.equal(databaseFor(client, result.uri).databaseName, "timetourbkk");
  } finally {
    await client.close();
  }
});

test("pasted links preserve their credentials, auth source and database selection", async () => {
  for (const uri of [
    prefix + "/?appName=Travel&retryWrites=true&w=majority",
    prefix + "/timetourbkk?authSource=admin",
    "mongodb://me:p%40ss@a.test:27017,b.test:27017/timetourbkk?tls=true",
  ]) {
    const result = prepareConnection({ uri: " " + uri + " " });
    assert.equal(result.uri, uri);
    const client = createClient(uri, "remote");
    assert.equal(databaseFor(client, uri).databaseName, "timetourbkk");
    await client.close();
  }
});

test("unusable targets and unsafe options return only a fixed error code", () => {
  for (const uri of [
    "",
    "https://example.org",
    prefix + "/other",
    "mongodb+srv://user:<db_password>@cluster.example.invalid/",
    "mongodb+srv://user:bad%@cluster.example.invalid/",
    "mongodb+srv://user:bad@value@cluster.example.invalid/",
    "mongodb+srv://user:value@localhost/",
    "mongodb+srv://user:value@cluster.example.invalid:27017/",
    "mongodb://user:value@cluster.example.invalid/",
    prefix + "/?tls=false",
    prefix + "/?tlsAllowInvalidCertificates=true",
    prefix + "/?appName=one&AppName=two",
    prefix + "/?tlsCAFile=example",
  ]) {
    const result = prepareConnection({ uri });
    assert.deepEqual(Object.keys(result), ["error"]);
  }
  for (const invalid of [
    "localhost",
    "example.invalid/?x",
    "a@b.com",
    "a.test:123",
    "127.0.0.1",
  ]) {
    assert.deepEqual(
      prepareConnection({
        host: invalid,
        username: "user",
        password: "example",
      }),
      { error: "format" },
    );
  }
});
