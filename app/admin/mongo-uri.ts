export type ConnectionInput =
  { uri: string } | { host: string; username: string; password: string };

type Result =
  | { uri: string; hosts: string }
  | { error: "missing" | "format" | "database" | "tls" | "options" };

const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const options = new Set([
  "appname",
  "authsource",
  "authmechanism",
  "replicaset",
  "retryreads",
  "retrywrites",
  "w",
  "wtimeoutms",
  "readpreference",
  "readconcernlevel",
  "compressors",
  "tls",
  "ssl",
]);

function validHost(address: string, srv: boolean) {
  const parts = address.split(":");
  const [host, port] = parts;
  if (!hostname.test(host) || host.length > 253 || /\.localhost$/i.test(host))
    return false;
  return (
    parts.length === 1 ||
    (!srv &&
      parts.length === 2 &&
      /^\d{1,5}$/.test(port) &&
      Number(port) > 0 &&
      Number(port) <= 65535)
  );
}

// Browser-only format check. Leave a pasted URI's database path and authSource
// intact. The server selects timetourbkk when the path is empty.
export function prepareConnection(input: ConnectionInput): Result {
  let uri: string;
  if ("uri" in input) {
    uri = input.uri.trim();
    if (!uri) return { error: "missing" };
  } else {
    const host = input.host.trim();
    const { username, password } = input;
    if (!host || !username || !password) return { error: "missing" };
    if (
      !validHost(host, true) ||
      /[\u0000-\u001f\u007f]/.test(username + password)
    )
      return { error: "format" };
    try {
      uri =
        "mongodb+srv://" +
        encodeURIComponent(username) +
        ":" +
        encodeURIComponent(password) +
        "@" +
        host +
        "/timetourbkk?authSource=admin&retryWrites=true&w=majority";
    } catch {
      return { error: "format" };
    }
  }

  const match =
    /^(mongodb(?:\+srv)?):\/\/([^:@/?#]+):([^:@/?#]+)@([^@/?#]+)(?:\/([^?#]*))?(?:\?([^#]+))?$/.exec(
      uri,
    );
  if (!match || uri.length > 4096 || /[\s<>\\]/.test(uri))
    return { error: "format" };
  const [, scheme, user, secret, hosts, database, query] = match;
  if (database && database !== "timetourbkk") return { error: "database" };
  const srv = scheme === "mongodb+srv";
  if (
    (srv && hosts.includes(",")) ||
    !hosts.split(",").every((h) => validHost(h, srv))
  )
    return { error: "format" };
  try {
    if (
      /[$\[\]]/.test(user + secret) ||
      /[\u0000-\u001f\u007f]/.test(decodeURIComponent(uri))
    )
      return { error: "format" };
  } catch {
    return { error: "format" };
  }

  let tls = srv;
  const seen = new Set<string>();
  for (const [name, value] of new URLSearchParams(query)) {
    const key = name.toLowerCase();
    if (key === "tls" || key === "ssl") {
      if (value !== "true") return { error: "tls" };
      tls = true;
    }
    if (!options.has(key) || !value || seen.has(key))
      return { error: "options" };
    seen.add(key);
  }
  return tls ? { uri, hosts } : { error: "tls" };
}
