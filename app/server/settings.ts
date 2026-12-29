import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { db } from "./db";
import { environment } from "./hosting";
import { databaseIssue } from "./mongo-config";
import {
  defaultPickups,
  defaultProvinces,
  masterValidation,
} from "../master-data";
import { usdDisplay } from "./currency";
import { marketGallery, marketPlan, trips } from "../trips";
import {
  normalizeTour,
  tourImagePattern,
  tourValidation,
} from "../tour-catalog";
import { emailStatus } from "./email";
import { checkTourImages } from "./tour-images";
import { renderTemplate, templateSample, type Account } from "../platform";
import config from "./communication.json";
const stamp = z.union([z.literal(""), z.iso.datetime()]);
const price = z
  .number()
  .min(0)
  .max(1000000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7);
const text = z.string().trim().min(1).max(160);
const pair = z.array(text).length(2);
const masterId = z.string().regex(/^[a-z0-9-]{1,64}$/i);
const master = z.strictObject({
  id: masterId,
  name: pair,
  active: z.boolean(),
});
const point = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
]);
const pickup = master.extend({
  point,
  extra: z.boolean(),
  bangkok: z.boolean(),
});
const itinerary = {
  stops: z.array(pair).min(1).max(12),
  points: z.array(point).min(1).max(12),
};
const plan = z.strictObject({ id: masterId, name: pair, ...itinerary });
const phone = z
  .string()
  .trim()
  .refine(
    (v) =>
      !v ||
      (/^\+?[\d ()-]{6,24}$/.test(v) &&
        /^\d{6,15}$/.test(v.replace(/\D/g, ""))),
  );
const image = z.string().regex(tourImagePattern);
const tour = z
  .strictObject({
    id: z.int().nonnegative(),
    order: z.int().min(0).max(99999),
    name: pair,
    place: pair,
    description: z.array(z.string().trim().max(1500)).length(2),
    image,
    gallery: z.array(image).max(6),
    active: z.boolean(),
    archived: z.boolean(),
    ...itinerary,
    provinceId: masterId.optional(),
    minDays: z.int().min(1).max(7),
    kind: z.enum(["bangkok", "airport", "province"]),
    plans: z.array(plan).max(4),
    departures: z
      .array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/))
      .min(2)
      .max(7),
    durationMinutes: z.int().min(60).max(1200),
    maxPassengers: z.int().min(1).max(4),
    baseFare: price.refine((n) => n >= 0.01).nullable(),
    discount: price.refine((n) => n <= 100).nullable(),
  })
  .refine((item) => !tourValidation(item));
const template = z.strictObject({
  heading: text,
  body: z.string().trim().min(1).max(3000),
  enabled: z.boolean(),
});
const schema = z.strictObject({
  usdAuto: z.boolean(),
  usdRate: price.refine((n) => n >= 1 && n <= 1000),
  contactPhone: phone,
  contactPhone2: phone,
  depositPercent: z.int().min(0).max(100),
  provinces: z.array(master).min(1).max(100),
  pickups: z.array(pickup).min(1).max(100),
  baseFare: price.refine((n) => n >= 0.01),
  extraFare: price,
  discount: price.refine((n) => n <= 100),
  discountEnabled: z.boolean(),
  discountStart: stamp,
  discountEnd: stamp,
  tours: z
    .array(tour)
    .min(trips.length)
    .max(100)
    .refine((rows) => rows.every((row, i) => row.id === i)),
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
  usdAuto: false,
  usdRate: 34.04,
  contactPhone: "092-257-8652",
  contactPhone2: "",
  depositPercent: 0,
  provinces: defaultProvinces,
  pickups: defaultPickups,
  baseFare: 3000,
  extraFare: 300,
  discount: 10,
  discountEnabled: true,
  discountStart: "",
  discountEnd: "",
  tours: trips.map((seed, i) => normalizeTour(seed, i)),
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
  catalogVersion?: number;
  values: Values;
  reason: string;
  actor: string;
  createdAt: Date;
  changes: string[];
};
const initial: Revision = {
  _id: 1,
  catalogVersion: 2,
  values: defaults,
  actor: "system",
  reason: environment,
  createdAt: new Date(0),
  changes: [],
};
const versions = db.collection<Revision>("configVersions");
const drafts = db.collection<{
  _id: string;
  catalogVersion?: number;
  version: number;
  patch: Partial<Values>;
  reason: string;
}>("drafts");
// Enrich pre-expansion revisions on read, without replacing a published tour
// ID or bringing back an image/plan the admin subsequently removed.
function readCatalog(values: Partial<Values>, version = 1) {
  const tours = values.tours?.map(normalizeTour);
  const provinces = values.provinces?.slice();
  if (version < 2) {
    const province = defaultProvinces.find((p) => p.id === "nonthaburi")!;
    if (provinces && !provinces.some((p) => p.id === province.id))
      provinces.push(province);
    if (tours) {
      const start = 11;
      tours.push(...defaults.tours.slice(tours.length, start));
      for (const seed of defaults.tours.slice(start)) {
        if (
          tours.length >= 100 ||
          tours.some((row) => row.image === seed.image)
        )
          continue;
        tours.push({ ...seed, id: tours.length, order: tours.length });
      }
      const first = tours[0];
      if (first?.provinceId === "ayutthaya") {
        if (
          first.plans.length < 4 &&
          !first.plans.some((p) => p.id === marketPlan.id)
        )
          first.plans = [...first.plans, marketPlan];
        first.gallery = [
          ...new Set([...first.gallery, ...marketGallery]),
        ].slice(0, 6);
      }
    }
  }
  return { tours, provinces };
}
function readRevision(row: Revision): Revision {
  const { tours, provinces } = readCatalog(row.values, row.catalogVersion);
  return {
    ...row,
    values: {
      ...defaults,
      ...row.values,
      provinces: provinces ?? defaultProvinces,
      pickups: row.values.pickups ?? defaultPickups,
      tours: tours ?? defaults.tours,
    },
  };
}
export const current = async () => {
  // Explicit connect recovers a reused client after a failed initial handshake.
  await db.client.connect();
  const row = await versions.findOne({}, { sort: { _id: -1 } });
  return row ? readRevision(row) : initial;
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
    pickups: values.pickups,
    provinces: values.provinces,
    contactPhone: values.contactPhone,
    contactPhone2: values.contactPhone2,
    usdRate: values.usdRate,
    baseFare,
    extraFare,
    discount,
    discountEnabled:
      discountEnabled &&
      (!discountStart || now >= Date.parse(discountStart)) &&
      (!discountEnd || now < Date.parse(discountEnd)),
    chat,
    ai,
    tours,
  };
}
export async function settings() {
  const { values, _id } = await current();
  return { ...values, ...visible(values, _id) };
}
export async function getPublicConfig() {
  try {
    const { values, _id } = await current();
    const [mode, usd] = await Promise.all([
      emailStatus().catch(() => "BLOCKED"),
      usdDisplay(values.usdAuto, values.usdRate),
    ]);
    return {
      ...visible(values, _id),
      ...usd,
      emailLive: mode === "LIVE",
      emailUnavailable: mode === "OFF" || mode === "BLOCKED",
      offline: false,
    };
  } catch (error) {
    console.error("Public settings read failed:", databaseIssue(error));
    return {
      ...visible(defaults, 1),
      emailLive: false,
      emailUnavailable: true,
      offline: true,
    };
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
  const draft = await drafts.findOne({ _id: id });
  if (draft) {
    const { tours, provinces } = readCatalog(draft.patch, draft.catalogVersion);
    if (tours) draft.patch.tours = tours;
    if (provinces) draft.patch.provinces = provinces;
  }
  return draft;
}
function validate(data: unknown) {
  const values = schema.parse(data);
  if (masterValidation(values.provinces, values.pickups, values.tours))
    throw Error("INVALID");
  for (const item of values.tours) {
    const province = values.provinces.find((p) => p.id === item.provinceId);
    if (!province) throw Error("INVALID");
    item.place = province.name;
  }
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
    const vars = templateSample(original.event, preview);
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
    const restored = readRevision(source).values;
    // Rollback must not free any published identifiers for reuse.
    restored.tours.push(
      ...active.values.tours
        .slice(restored.tours.length)
        .map((row) => ({ ...row, active: false, archived: true })),
    );
    const restoreList = <T extends { id: string; active: boolean }>(
      prior: T[],
      published: T[],
    ) => [
      ...prior,
      ...published
        .filter((p) => !prior.some((row) => row.id === p.id))
        .map((p) => ({ ...p, active: false })),
    ];
    restored.provinces = restoreList(
      restored.provinces,
      active.values.provinces,
    );
    restored.pickups = restoreList(restored.pickups, active.values.pickups);
    patch = Object.fromEntries(
      Object.entries(restored).filter(([key]) => keys.includes(key)),
    );
  }
  if (!patch || Object.keys(patch).some((k) => !keys.includes(k)))
    throw Error("FORBIDDEN");
  const values = validate({ ...active.values, ...patch });
  if (values.tours.length < active.values.tours.length) throw Error("INVALID");
  for (const key of ["provinces", "pickups"] as const) {
    if (
      active.values[key].some(
        (old) => !values[key].some((p) => p.id === old.id),
      )
    )
      throw Error("INVALID");
  }
  if (patch.tours) await checkTourImages(values.tours);
  const changes = Object.keys(patch).filter(
    (k) =>
      !isDeepStrictEqual(
        active.values[k as keyof Values],
        values[k as keyof Values],
      ),
  );
  if (!changes.length) throw Error("UNCHANGED");
  if (action === "draft") {
    await drafts.replaceOne(
      { _id: user.id },
      { version: input.version, catalogVersion: 2, patch, reason },
      { upsert: true },
    );
    return { version: active._id, changes };
  }
  try {
    await versions.insertOne({
      _id: active._id + 1,
      catalogVersion: 2,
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
  return { version: active._id + 1, changes };
}
