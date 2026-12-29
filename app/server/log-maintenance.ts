import { timingSafeEqual } from "node:crypto";
import { BSON, ObjectId, type ClientSession, type Filter } from "mongodb";
import { z } from "zod";
import {
  logKinds,
  type LogBackup,
  type LogPreview,
  type LogResult,
} from "../log-maintenance";
import { db } from "./db";
import { digest, signLogBackup } from "./auth";
import { environment } from "./hosting";

const selection = z.object({
  kind: z.enum(logKinds),
  before: z.iso
    .date()
    .refine((day) => Date.parse(day + "T00:00:00+07:00") <= Date.now()),
});
const clear = selection.extend({
  confirm: z.literal("CLEAR"),
  token: z.string().regex(/^[a-f0-9]{24}\.\d{13}\.[a-f0-9]{64}$/),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
type Selection = z.infer<typeof selection>;
type Row = { _id: ObjectId | string; ref?: string };
const audit = db.collection("auditLogs");
const maxBytes = 1024 * 1024;
const maxRows = 500;

function scope({ kind, before }: Selection) {
  const cutoff = { $lt: new Date(before + "T00:00:00+07:00") };
  if (kind === "audit") {
    return {
      logs: db.collection<Row>("auditLogs"),
      filter: { environment, createdAt: cutoff },
      date: "createdAt",
    };
  }
  // Deliveries double as a queue. Never touch retryable jobs, in-app notices
  // or the BOUNCE entries used for suppression. Older jobs are DB-scoped.
  return {
    logs: db.collection<Row>("deliveries"),
    filter: {
      channel: "EMAIL",
      environment: { $in: [null, environment] },
      at: cutoff,
      status: {
        $in: [
          "SIMULATED",
          "ACCEPTED",
          "CANCELLED",
          "OFF",
          "SKIPPED",
          "FAILED",
          "TIMEOUT",
          "QUOTA",
          "BLOCKED",
        ],
      },
    },
    date: "at",
  };
}

// Deterministic canonical Extended JSON preserves BSON types and lets us
// validate the saved bytes against a fresh read without a second database copy.
async function batch(input: Selection, session?: ClientSession) {
  const { logs, filter, date } = scope(input);
  const options = { session, maxTimeMS: 8000 };
  const total = await logs.countDocuments(filter, options);
  const header = JSON.stringify({
    format: "TimeTourBKK.logs.v1",
    environment,
    ...input,
    timeZone: "Asia/Bangkok",
  });
  const start = header.slice(0, -1) + ',"records":[';
  const end = "]}\n";
  let bytes = Buffer.byteLength(start + end);
  const rows: Row[] = [];
  const encoded: string[] = [];
  const cursor = logs
    .find(filter, { ...options, promoteValues: false })
    .sort({ [date]: 1, _id: 1 })
    .limit(maxRows)
    .batchSize(100);
  for await (const row of cursor) {
    const line = BSON.EJSON.stringify(row, { relaxed: false });
    const length = Buffer.byteLength(line) + (rows.length ? 1 : 0);
    if (bytes + length > maxBytes) {
      if (!rows.length) throw Error("LIMIT");
      break;
    }
    bytes += length;
    encoded.push(line);
    rows.push(row);
  }
  const preview: LogPreview = {
    total,
    count: rows.length,
    bytes: rows.length ? bytes : 0,
  };
  return { rows, preview, content: start + encoded.join(",") + end };
}

function signature(
  actor: string,
  sessionToken: string,
  id: string,
  expires: string,
  checksum: string,
) {
  // The file digest covers kind, cutoff, environment and the exact rows.
  return signLogBackup(
    JSON.stringify([actor, digest(sessionToken), id, expires, checksum]),
  );
}

export async function previewLogs(body: unknown) {
  return (await batch(selection.parse(body))).preview;
}

export async function backupLogs(
  actor: string,
  sessionToken: string,
  body: unknown,
): Promise<LogBackup> {
  const input = selection.parse(body);
  const { preview, content } = await batch(input);
  if (!preview.count) throw Error("STALE");
  const requestId = new ObjectId().toHexString();
  const expires = String(Date.now() + 600000);
  const proof = signature(
    actor,
    sessionToken,
    requestId,
    expires,
    digest(content),
  );
  await audit.insertOne({
    actor,
    environment,
    source: "server",
    createdAt: new Date(),
    action: "logBackup",
    outcome: "completed",
    requestId,
    target: input.kind + " < " + input.before,
    count: preview.count,
  });
  return {
    ...preview,
    content,
    filename:
      [
        "TimeTourBKK",
        environment,
        input.kind,
        "before",
        input.before,
        requestId,
      ].join("-") + ".json",
    token: [requestId, expires, proof].join("."),
  };
}

export async function clearLogs(
  actor: string,
  sessionToken: string,
  body: unknown,
): Promise<LogResult> {
  const { kind, before, token, checksum } = clear.parse(body);
  const [requestId, expires, proof] = token.split(".");
  const expected = signature(actor, sessionToken, requestId, expires, checksum);
  if (
    Number(expires) <= Date.now() ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(proof))
  )
    throw Error("STALE");
  const { logs, filter } = scope({ kind, before });
  async function commit(session?: ClientSession) {
    const { rows, preview, content } = await batch({ kind, before }, session);
    if (
      !rows.length ||
      digest(content) !== checksum ||
      Number(expires) <= Date.now()
    )
      throw Error("STALE");

    // Reserve a unique clear event before any destructive write. Replaying a
    // token can never authorize another batch, even after an external restore.
    const _id = new ObjectId(requestId);
    await audit.insertOne(
      {
        _id,
        actor,
        environment,
        source: "server",
        createdAt: new Date(),
        requestId,
        action: "logClear",
        outcome: "started",
        target: kind + " < " + before,
        count: rows.length,
      },
      { session },
    );
    const match: Filter<Row> = {
      ...filter,
      _id: { $in: rows.map((row) => row._id) },
    };
    // Keep the identifiers checked by materialize() and manual resend to
    // avoid re-creating a delivery after its log content has been purged.
    const archive = [
      { $project: { _id: 1, ref: 1, archived: { $literal: true } } },
    ];
    let deleted;
    if (session) {
      deleted =
        kind === "audit"
          ? (await logs.deleteMany(match, { session })).deletedCount
          : (await logs.updateMany(match, archive, { session })).modifiedCount;
    } else {
      // A standalone development server cannot use transactions. Compare
      // the entire original document atomically on each individual write.
      const result = await logs.bulkWrite(
        rows.map((row) => {
          const exact = {
            _id: row._id,
            $expr: { $eq: ["$$ROOT", { $literal: row }] },
          };
          return kind === "audit"
            ? { deleteOne: { filter: exact } }
            : { updateOne: { filter: exact, update: archive } };
        }),
      );
      deleted = result.deletedCount + result.modifiedCount;
    }
    if (deleted !== rows.length && session) throw Error("STALE");
    await audit.updateOne(
      { _id },
      { $set: { outcome: "completed", count: deleted } },
      { session },
    );
    return { deleted, remaining: Math.max(0, preview.total - deleted) };
  }

  const hello = await db.command({ hello: 1 });
  if (hello.setName || hello.msg === "isdbgrid") {
    return db.client.withSession((session) =>
      session.withTransaction(() => commit(session), {
        readConcern: { level: "snapshot" },
      }),
    );
  }
  return commit();
}
