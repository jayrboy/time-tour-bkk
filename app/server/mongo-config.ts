import {
  MongoClient,
  MongoNetworkError,
  MongoServerError,
  MongoServerSelectionError,
  MongoTopologyClosedError,
} from "mongodb";

// Log only fixed categories. Driver error messages can contain server addresses.
export function databaseIssue(error: unknown) {
  if (error instanceof MongoServerError) {
    if (error.code === 18 || error.code === 8000) return "authentication";
    if (error.code === 13) return "permissions";
    return "server-error";
  }
  if (error instanceof MongoTopologyClosedError) return "connection-closed";
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? error.cause.message : "";
    const message = error.message + " " + cause;
    if (/querySrv|ENOTFOUND|ECONNREFUSED.*DNS|EAI_AGAIN/i.test(message))
      return "dns";
    if (/TLS|SSL|certificate/i.test(message)) return "tls";
    if (/ECONNRESET|ECONNREFUSED|ETIMEDOUT/i.test(message)) return "network";
  }
  if (error instanceof MongoServerSelectionError) return "server-selection";
  if (error instanceof MongoNetworkError) return "network";
  return "unavailable";
}

const localUri = "mongodb://localhost:27017/timetourbkk";
const loopback = (host: string) =>
  /^(?:localhost\.?|127(?:\.\d+){3}|::1|0\.0\.0\.0|::)$/i.test(host);

// Atlas often provides a URI without a database path. Select the application
// database separately so the connection's authentication source stays intact.
export function databaseFor(client: MongoClient, uri: string | undefined) {
  const configured = client.db();
  if (!uri || configured.databaseName !== "test") return configured;
  return /^mongodb(?:\+srv)?:\/\/[^/?]+\/[^/?]/i.test(uri)
    ? configured
    : client.db("timetourbkk");
}

export function createClient(
  uri: string | undefined,
  target: "app" | "local-seed" | "remote",
) {
  const remote = target === "remote";
  if (remote && !uri)
    throw Error("Set MONGODB_URI for the hosted timetourbkk database.");
  let client: MongoClient;
  try {
    // Each warm runtime owns one client. The driver applies these limits
    // separately to each server. Monitoring sockets are outside the pool.
    client = new MongoClient(uri || localUri, {
      serverSelectionTimeoutMS: remote ? 8000 : 4000,
      connectTimeoutMS: 6000,
      maxPoolSize: 3,
      minPoolSize: 0,
      maxConnecting: 1,
      maxIdleTimeMS: 30000,
      waitQueueTimeoutMS: 3000,
    });
  } catch {
    // A driver parse error can include user-supplied connection details.
    throw Error("Invalid MONGODB_URI.");
  }
  // The driver parses both DNS seed lists and comma-separated host lists without opening a socket.
  const options = client.options;
  const hosts = options.srvHost
    ? [options.srvHost]
    : options.hosts.map((entry) => entry.host);
  if (target === "app" && hosts.every((host) => host && loopback(host)))
    return client;
  const requireRemote = target !== "local-seed";
  if (
    databaseFor(client, uri).databaseName !== "timetourbkk" ||
    !hosts.length ||
    hosts.some((host) => !host || loopback(host) === requireRemote)
  )
    throw Error(
      "MONGODB_URI must select the " +
        (requireRemote ? "remote" : "local") +
        " timetourbkk database.",
    );
  // The driver normalizes tlsAllowInvalid* into Node's TLS options.
  if (
    requireRemote &&
    (!options.tls ||
      options.tlsInsecure ||
      options.rejectUnauthorized === false ||
      options.checkServerIdentity)
  )
    throw Error(
      "MONGODB_URI must use TLS with certificate and hostname verification.",
    );
  return client;
}

export async function checkVercel(env: Record<string, string | undefined>) {
  if (!env.TTB_JWT_SECRET || env.TTB_JWT_SECRET.trim().length < 32)
    throw Error(
      "Set TTB_JWT_SECRET to a random secret of at least 32 characters.",
    );
  if (
    env.CRON_SECRET &&
    (env.CRON_SECRET.trim().length < 32 ||
      env.CRON_SECRET === env.TTB_JWT_SECRET)
  )
    throw Error("Use an independent CRON_SECRET of at least 32 characters.");
  const client = createClient(env.MONGODB_URI, "remote");
  await client.close();
}
