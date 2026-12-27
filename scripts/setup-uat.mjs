import { randomBytes } from "node:crypto";
import { readFileSync, appendFileSync, existsSync } from "node:fs";
const file = ".env.local";
const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
const defaults = {
  MONGODB_URI: "mongodb://localhost:27017/timetourbkk",
  TTB_JWT_SECRET: randomBytes(48).toString("base64url"),
};
for (const id of ["ADMIN", "STAFF", "STAFF2", "DEVELOPER", "VIEWER"]) {
  defaults["TTB_" + id + "_PASSWORD"] = randomBytes(18).toString("base64url");
}
for (const [key, value] of Object.entries(defaults)) {
  if (!new RegExp("^" + key + "=", "m").test(existing))
    appendFileSync(file, "\n" + key + "=" + value + "\n", { mode: 0o600 });
}
console.log("UAT settings ready in .env.local");
