import { parseArgs } from "node:util";
import { createClient, databaseFor } from "../app/server/mongo-config.ts";
import { seedAdmin } from "../app/server/admin-credentials.ts";

const { values } = parseArgs({
  options: {
    rotate: { type: "boolean", default: false },
    remote: { type: "boolean", default: false },
  },
});
const client = createClient(
  process.env.MONGODB_URI,
  values.remote ? "remote" : "local-seed",
);
try {
  const result = await seedAdmin(
    databaseFor(client, process.env.MONGODB_URI),
    process.env.TTB_ADMIN_PASSWORD,
    values.rotate,
  );
  console.log(
    (values.remote ? "remote " : "local ") +
      "timetourbkk.uatAccess admin " +
      result,
  );
} catch {
  console.error(
    "Admin seed failed. Check the database connection, access permissions and TTB_ADMIN_PASSWORD (12 to 160 characters).",
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
