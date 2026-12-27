import { z } from "zod";
import { db } from "./db";
import { environment } from "./hosting";
import { databaseIssue } from "./mongo-config";
import { trips } from "../trips";
import { renderTemplate, type Account } from "../platform";
import config from "./communication.json";
const stamp = z.union([z.literal(""), z.iso.datetime()]);
const price = z
  .number()
  .min(0)
  .max(1000000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7);
const text = z.string().trim().min(1).max(160);
const pair = z.array(text).length(2);
const tour = z.strictObject({
  name: pair,
  active: z.boolean(),
  stops: z.array(pair).length(3),
});
const template = z.strictObject({
  heading: text,
  body: z.string().trim().min(1).max(3000),
  enabled: z.boolean(),
});
const schema = z.strictObject({
  baseFare: price.refine((n) => n > 0),
  extraFare: price,
  discount: price.refine((n) => n <= 100),
  discountEnabled: z.boolean(),
  discountStart: stamp,
  discountEnd: stamp,
  tours: z.array(tour).length(trips.length),
  quoteMinutes: z.int().min(1).max(60),
  chat: z.boolean(),
  ai: z.boolean(),
  leadMinutes: z.int().min(1).max(1440),
  reminders: z.boolean(),
  qr: z.boolean(),
  simulation: z.enum(["OK", "TIMEOUT", "BOUNCE", "QUOTA", "TEMPORARY"]),
  templates: z.array(template).length(config.templates.length),
});
export type Values = z.infer<typeof schema>;
export const defaults: Values = {
  baseFare: 3000,
  extraFare: 300,
  discount: 10,
  discountEnabled: true,
  discountStart: "",
  discountEnd: "",
  tours: trips.map(({ name, stops }) => ({ name, stops, active: true })),
  quoteMinutes: 15,
  chat: config.features.passengerChat,
  ai: config.features.aiAutoReply,
  leadMinutes: config.tripReminder.leadMinutes,
  reminders: true,
  qr: true,
  simulation: "OK",
  templates: config.templates.map((t) => ({
    heading: t.title ?? t.subject ?? "",
    body: t.body,
    enabled: true,
  })),
};
type Revision = {
  _id: number;
  values: Values;
  reason: string;
  actor: string;
  createdAt: Date;
  changes: string[];
};
const initial: Revision = {
  _id: 1,
  values: defaults,
  actor: "system",
  reason: environment,
  createdAt: new Date(0),
  changes: [],
};
const versions = db.collection<Revision>("configVersions");
const drafts = db.collection<{
  _id: string;
  version: number;
  patch: Partial<Values>;
  reason: string;
}>("drafts");
export const current = async () => {
  // Explicit connect recovers a reused client after a failed initial handshake.
  await db.client.connect();
  return (await versions.findOne({}, { sort: { _id: -1 } })) ?? initial;
};
export async function history() {
  const rows = await versions
    .find({}, { projection: { values: 0 } })
    .sort({ _id: -1 })
    .toArray();
  return [...rows, { ...initial, values: undefined }];
}
function visible(values: Values, version: number) {
  const {
    baseFare,
    extraFare,
    discount,
    discountEnabled,
    discountStart,
    discountEnd,
    chat,
    ai,
    tours,
  } = values;
  const now = Date.now();
  return {
    version,
    baseFare,
    extraFare,
    discount,
    discountEnabled:
      discountEnabled &&
      (!discountStart || now >= Date.parse(discountStart)) &&
      (!discountEnd || now < Date.parse(discountEnd)),
    chat,
    ai,
    tours: trips.map((t, i) => ({ ...t, ...tours[i] })),
  };
}
export async function settings() {
  const { values, _id } = await current();
  return { ...values, ...visible(values, _id) };
}
export async function getPublicConfig() {
  try {
    const { values, _id } = await current();
    return { ...visible(values, _id), offline: false };
  } catch (error) {
    console.error("Public settings read failed:", databaseIssue(error));
    return { ...visible(defaults, 1), offline: true };
  }
}
const tech = ["quoteMinutes", "chat", "ai", "qr", "simulation"];
export const allowed = (role: string) =>
  Object.keys(defaults).filter((k) =>
    role === "developer"
      ? tech.includes(k)
      : role === "admin" && !tech.includes(k),
  );
export async function draftFor(id: string) {
  return drafts.findOne({ _id: id });
}
function validate(data: unknown) {
  const values = schema.parse(data);
  if (
    values.discountStart &&
    values.discountEnd &&
    values.discountStart >= values.discountEnd
  )
    throw Error("INVALID");
  values.templates.forEach((t, i) => {
    const original = config.templates[i];
    const preview =
      config.templatePreviewData[original.locale as "en-GB" | "th-TH"];
    const keys =
      original.event === "NEWS_PUBLISHED"
        ? ["headline"]
        : original.event === "CHAT_WAITING"
          ? ["queueName", "requestedTime"]
          : original.event.startsWith("CHAT") ||
              original.event === "STAFF_REPLIED"
            ? []
            : original.event === "EMAIL_FAILED"
              ? ["bookingRef"]
              : [
                  "tourName",
                  "bookingRef",
                  "tripDate",
                  "meetingTime",
                  "departureTime",
                  "meetingPoint",
                  "passengerCount",
                ];
    const vars = Object.fromEntries(
      Object.entries(preview).filter(([k]) => keys.includes(k)),
    );
    renderTemplate(t.heading, vars);
    renderTemplate(t.body, vars);
  });
  return values;
}
export async function saveRevision(
  user: Account,
  action: string,
  input: {
    version: number;
    patch?: Partial<Values>;
    reason: string;
    source?: number;
  },
) {
  const active = await current();
  if (input.version !== active._id) throw Error("STALE");
  const keys = allowed(user.role);
  const reason = z.string().trim().min(2).max(300).parse(input.reason);
  let patch = input.patch;
  if (action === "rollback") {
    const source =
      input.source === 1
        ? initial
        : await versions.findOne({
            _id: z.int().positive().parse(input.source),
          });
    if (!source) throw Error("INVALID");
    patch = Object.fromEntries(
      Object.entries(source.values).filter(([key]) => keys.includes(key)),
    );
  }
  if (!patch || Object.keys(patch).some((k) => !keys.includes(k)))
    throw Error("FORBIDDEN");
  const values = validate({ ...active.values, ...patch });
  const changes = Object.keys(patch).filter(
    (k) =>
      JSON.stringify(active.values[k as keyof Values]) !==
      JSON.stringify(values[k as keyof Values]),
  );
  if (!changes.length) throw Error("UNCHANGED");
  if (action === "draft") {
    await drafts.replaceOne(
      { _id: user.id },
      { version: input.version, patch, reason },
      { upsert: true },
    );
    return;
  }
  try {
    await versions.insertOne({
      _id: active._id + 1,
      values,
      actor: user.id,
      reason,
      changes,
      createdAt: new Date(),
    });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw Error("STALE");
    throw e;
  }
  await drafts.deleteOne({ _id: user.id, version: input.version });
}
