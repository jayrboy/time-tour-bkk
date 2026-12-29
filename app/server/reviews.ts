import { createHmac, randomUUID } from "node:crypto";
import { Binary } from "mongodb";
import sharp from "sharp";
import { z } from "zod";
import { db } from "./db";
import { digest, rateLimit } from "./auth";
import { auditAction } from "./audit";
import { guestRows, type BookingRecord } from "./booking";
import { contactSchema, refSchema } from "./booking-rules";
import { current } from "./settings";
import { reviewLimitBytes, dbSize, limitBytes } from "./storage";
import { photoBytes } from "../upload-limits";

const pageSize = 12;
const reviews = db.collection<{
  _id: string;
  id: string;
  trip: number;
  verified?: boolean;
  stars: number;
  comment: string;
  createdAt: Date;
  photo?: Binary;
}>("reviews");
const budget = db.collection<{ _id: string; bytes: number; count: number }>(
  "storageBudget",
);
let indexes: Promise<string[]> | undefined;
async function ready() {
  await (indexes ??= reviews
    .createIndexes([
      { key: { id: 1 }, unique: true },
      { key: { createdAt: -1, id: -1 } },
    ])
    .catch((e) => {
      indexes = undefined;
      throw e;
    }));
}

export async function listReviews(page: number) {
  await ready();
  const [rows, summary] = await Promise.all([
    reviews
      .find(
        {},
        {
          projection: {
            _id: 0,
            id: 1,
            stars: 1,
            comment: 1,
            trip: 1,
            // Historical reviews could only be submitted for completed bookings.
            verified: { $ifNull: ["$verified", true] },
            createdAt: 1,
            hasPhoto: { $eq: [{ $type: "$photo" }, "binData"] },
          },
        },
      )
      .sort({ createdAt: -1, id: -1 })
      .skip(page * pageSize)
      .limit(pageSize + 1)
      .toArray(),
    reviews
      .aggregate<{ total: number; average: number }>([
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            average: { $avg: "$stars" },
          },
        },
      ])
      .next(),
  ]);
  return {
    total: summary?.total ?? 0,
    average: summary?.average ?? 0,
    more: rows.length > pageSize,
    items: rows.slice(0, pageSize),
  };
}

export async function getReviewPhoto(id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const item = await reviews.findOne({ id }, { projection: { photo: 1 } });
  return item?.photo?.value();
}

function complete(row: BookingRecord) {
  return (
    row.status === "CONFIRMED" &&
    row.returnAt instanceof Date &&
    +row.returnAt <= Date.now()
  );
}

// Only return indices in the caller's own list. Never expose references,
// guest identifiers or booking metadata through the public feed.
export async function eligibleReviews(guest: string, refs: string[]) {
  const trips = (await guestRows(guest)).filter(complete);
  const keys = new Set(trips.map((row) => digest(row.ref)));
  const existing = await reviews
    .find({ _id: { $in: [...keys] } }, { projection: { _id: 1 } })
    .toArray();
  for (const item of existing) keys.delete(item._id);
  return refs.flatMap((ref, i) => (keys.has(digest(ref)) ? [i] : []));
}

export class ReviewError extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code);
  }
}

const fields = {
  stars: z
    .string()
    .regex(/^[1-5]$/)
    .transform(Number),
  comment: z.string().trim().min(1).max(800),
  consent: z.literal("true"),
  photo: z.instanceof(File).optional(),
};
const submission = z.union([
  z.strictObject({ ...fields, ref: refSchema }),
  z.strictObject({
    ...fields,
    email: contactSchema.shape.email,
    trip: z
      .string()
      .regex(/^(0|[1-9]\d{0,8})$/)
      .transform(Number),
  }),
]);

async function reviewTarget(
  guest: string | null,
  input: z.infer<typeof submission>,
) {
  if ("ref" in input) {
    if (!guest) throw new ReviewError(401, "INELIGIBLE");
    const [row] = await guestRows(guest, input.ref);
    if (!row || !complete(row)) throw new ReviewError(403, "INELIGIBLE");
    return {
      _id: digest(row.ref),
      trip: row.trip,
      verified: true,
      privateFields: [row.name, row.email, row.phone],
    };
  }

  // Cap public submissions even when a visitor resets their guest cookie.
  if (!(await rateLimit("review-public", 60, 60)))
    throw new ReviewError(429, "LIMIT");
  const tour = (await current()).values.tours[input.trip];
  if (!tour?.active || tour.archived) throw new ReviewError(400, "UNAVAILABLE");
  const key = process.env.TTB_JWT_SECRET;
  if (!key || key.length < 32) throw new ReviewError(503, "OFFLINE");
  // Keep only a tour-specific duplicate key. Never store a public reviewer's
  // email, match it to a reservation or present it as proof of travel.
  const _id = createHmac("sha256", key)
    .update("TimeTourBKK:public-review:" + input.trip + ":" + input.email)
    .digest("hex");
  return { _id, trip: input.trip, verified: false, privateFields: [] };
}

async function preparePhoto(file: File) {
  if (!file.size || file.size > photoBytes) throw new ReviewError(413, "PHOTO");
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), {
      limitInputPixels: 24_000_000,
      failOn: "error",
    });
    const { format, pages } = await image.metadata();
    if (!["jpeg", "webp", "png"].includes(format) || (pages ?? 1) !== 1)
      throw new ReviewError(415, "PHOTO");
    // Re-encode without the original file name, GPS coordinates or other metadata.
    for (const size of [960, 640]) {
      const data = await image
        .clone()
        .rotate()
        .resize(size, size, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 76 })
        .toBuffer();
      if (data.length <= 160 * 1024) return new Binary(data);
    }
    throw new ReviewError(413, "PHOTO");
  } catch (e) {
    if (e instanceof ReviewError) throw e;
    throw new ReviewError(400, "PHOTO");
  }
}

async function reservePhoto(bytes: number) {
  const { dataBytes, indexBytes } = await dbSize();
  if (
    dataBytes === null ||
    indexBytes === null ||
    dataBytes + indexBytes + bytes >= limitBytes * 0.8
  )
    throw new ReviewError(507, "STORAGE");
  await budget.updateOne(
    { _id: "reviewPhotos" },
    { $setOnInsert: { bytes: 0, count: 0 } },
    { upsert: true },
  );
  const reserved = await budget.updateOne(
    {
      _id: "reviewPhotos",
      bytes: { $lte: reviewLimitBytes - bytes },
      count: { $lt: 1024 },
    },
    { $inc: { bytes, count: 1 } },
  );
  if (!reserved.modifiedCount) throw new ReviewError(507, "STORAGE");
}

export async function publishReview(guest: string | null, form: FormData) {
  const entries = Object.fromEntries(form);
  if (Object.keys(entries).length !== Array.from(form.keys()).length)
    throw new ReviewError(400, "INVALID");
  const parsed = submission.safeParse(entries);
  if (!parsed.success) throw new ReviewError(400, "INVALID");
  const { stars, comment, photo } = parsed.data;
  const { _id, trip, verified, privateFields } = await reviewTarget(
    guest,
    parsed.data,
  );
  const normalized = comment.normalize("NFKC").toLowerCase();
  if (
    /@|https?:\/\/|www\.|ttb[-\s]|(?:\p{Nd}[\s().+-]*){7}/iu.test(normalized) ||
    privateFields.some(
      (field) =>
        field?.length >= 3 &&
        normalized.includes(field.normalize("NFKC").toLowerCase()),
    )
  )
    throw new ReviewError(400, "PRIVATE");
  await ready();
  if (await reviews.findOne({ _id }, { projection: { _id: 1 } }))
    throw new ReviewError(409, "REVIEWED");
  const data = photo ? await preparePhoto(photo) : undefined;
  if (data) await reservePhoto(data.length());
  const id = randomUUID();
  try {
    await reviews.insertOne({
      _id,
      id,
      trip,
      verified,
      stars,
      comment,
      createdAt: new Date(),
      ...(data ? { photo: data } : {}),
    });
  } catch (error) {
    // Concurrent submissions share a duplicate key. Undo only a definite
    // duplicate, since a network failure may occur after a successful write.
    if ((error as { code?: number })?.code !== 11000) throw error;
    if (data)
      await budget.updateOne(
        { _id: "reviewPhotos" },
        { $inc: { bytes: -data.length(), count: -1 } },
      );
    throw new ReviewError(409, "REVIEWED");
  }
  await auditAction(verified ? "passenger" : "guest", "review.publish", {
    target: id,
  });
}
