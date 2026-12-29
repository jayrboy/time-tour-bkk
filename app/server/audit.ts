import { z } from "zod";
import { ObjectId, type Filter, type Document } from "mongodb";
import { fileOperations, outcomes, type Outcome } from "../audit";
import { db } from "./db";
import { environment } from "./hosting";

const logs = db.collection("auditLogs");
const clientEvent = z.strictObject({
  action: z.literal("auditFile"),
  operation: z.enum(fileOperations),
  outcome: z.enum(outcomes),
  requestId: z.uuid(),
  count: z.int().min(0).max(1_000_000),
});

export async function auditFile(actor: string, body: unknown) {
  const { operation, requestId, outcome, count } = clientEvent.parse(body);
  if (operation.startsWith("master.") && count > 100) throw Error("INVALID");
  await logs.insertOne({
    actor,
    environment,
    createdAt: new Date(),
    source: "browser",
    action: operation,
    requestId,
    outcome,
    count,
    ...(outcome === "failed" && {
      code: operation.endsWith(".import") ? "IMPORT_FAILED" : "EXPORT_FAILED",
    }),
  });
}

type Details = {
  target?: string;
  count?: number;
  requestId?: string;
  outcome?: Outcome;
  code?: string;
};

// Never put raw exceptions, request bodies or search terms in the log.
// A tracking outage must not cause an already committed change to be retried.
export async function auditAction(
  actor: string,
  action: string,
  details: Details = {},
) {
  try {
    await logs.insertOne({
      actor,
      action,
      environment,
      createdAt: new Date(),
      source: "server",
      outcome: "completed",
      ...details,
    });
  } catch {
    console.error("Admin audit write failed", action);
  }
}
export function auditFailure(
  actor: string,
  action: string,
  error: unknown,
  requestId?: string,
) {
  const known = [
    "STALE",
    "LIMIT",
    "INVALID",
    "ACCOUNT_EXISTS",
    "FORBIDDEN",
    "UNCHANGED",
    "INVALID_TEMPLATE",
    "UNKNOWN_VARIABLE",
  ];
  const code =
    error instanceof z.ZodError
      ? "INVALID"
      : error instanceof Error && known.includes(error.message)
        ? error.message
        : "UNAVAILABLE";
  return auditAction(actor, action, {
    outcome: "failed",
    code,
    ...(requestId && { requestId }),
  });
}

const querySchema = z
  .object({
    page: z.int().min(1).max(100000).default(1),
    search: z.string().trim().max(100).default(""),
    outcome: z.enum(outcomes).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to);

const limit = 30;
let index: Promise<string> | undefined;
export async function auditPage(input: unknown) {
  const { page, search, outcome, from, to } = querySchema.parse(input);
  await (index ??= logs
    .createIndex({ environment: 1, createdAt: -1, _id: -1 })
    .catch((e) => {
      index = undefined;
      throw e;
    }));
  const filter: Filter<Document> = { environment };
  if (from || to)
    filter.createdAt = {
      ...(from && { $gte: new Date(from + "T00:00:00+07:00") }),
      ...(to && {
        $lt: new Date(Date.parse(to + "T00:00:00+07:00") + 86400000),
      }),
    };
  if (outcome)
    filter.outcome =
      outcome === "completed" ? { $in: [null, "completed"] } : outcome;
  if (search) {
    const text = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = ["actor", "action", "target", "requestId", "code"].map(
      (key) => ({ [key]: text }),
    );
    if (ObjectId.isValid(search))
      filter.$or.push({ _id: new ObjectId(search) });
  }
  const items = await logs
    .find(filter, {
      projection: {
        actor: 1,
        action: 1,
        target: 1,
        createdAt: 1,
        requestId: 1,
        source: 1,
        outcome: 1,
        count: 1,
        code: 1,
      },
      maxTimeMS: 4000,
    })
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit + 1)
    .toArray();
  return { items: items.slice(0, limit), page, more: items.length > limit };
}
