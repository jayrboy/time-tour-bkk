import type { MongoClient } from "mongodb";
import { isVercel } from "./hosting";
import { createClient, databaseFor } from "./mongo-config";
const shared = globalThis as typeof globalThis & {
  timeTourClient?: MongoClient;
};
export const client = (shared.timeTourClient ??= createClient(
  process.env.MONGODB_URI,
  isVercel() ? "remote" : "app",
));
export const db = databaseFor(client, process.env.MONGODB_URI);
