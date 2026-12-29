import { db } from "./db";

const MiB = 1024 * 1024;
export const reviewLimitBytes = 16 * MiB;
export const limitBytes = 512 * MiB;
const imageLimitBytes = 64 * MiB;
const budget = db.collection<{ _id: string; bytes: number; ids: string[] }>(
  "storageBudget",
);
const key = "tourImages";
export async function dbSize() {
  try {
    const { dataSize, indexSize } = await db.command({
      dbStats: 1,
      scale: 1,
      maxTimeMS: 2500,
    });
    if (
      Number.isSafeInteger(dataSize) &&
      dataSize >= 0 &&
      Number.isSafeInteger(indexSize) &&
      indexSize >= 0
    )
      return { dataBytes: dataSize as number, indexBytes: indexSize as number };
  } catch {
    // Some Atlas roles cannot read statistics. Never interpret missing data as zero.
  }
  return { dataBytes: null, indexBytes: null };
}
export async function storageStatus() {
  const [size, images] = await Promise.all([
    dbSize(),
    budget
      .find(
        { _id: { $in: [key, "reviewPhotos"] } },
        { projection: { bytes: 1 } },
      )
      .toArray(),
  ]);
  const {
    maxPoolSize,
    minPoolSize,
    maxConnecting,
    waitQueueTimeoutMS,
    maxIdleTimeMS,
  } = db.client.options;
  return {
    database: db.databaseName,
    ...size,
    limitBytes,
    imageLimitBytes,
    imageBytes: images.find((row) => row._id === key)?.bytes ?? 0,
    reviewBytes: images.find((row) => row._id === "reviewPhotos")?.bytes ?? 0,
    reviewLimitBytes,
    maxPoolSize,
    minPoolSize,
    maxConnecting,
    waitQueueTimeoutMS,
    maxIdleTimeMS,
  };
}

// Reserve once per content digest across all Vercel runtimes. If the write is
// interrupted a retry with the same image can finish it without charging twice.
export async function reserveImage(id: string, bytes: number) {
  if (!/^[a-f0-9]{64}$/.test(id) || !Number.isSafeInteger(bytes) || bytes <= 0)
    throw Error("INVALID");
  const { dataBytes, indexBytes } = await dbSize();
  if (dataBytes === null || indexBytes === null) return 503;
  if (dataBytes + indexBytes + bytes >= limitBytes * 0.8) return 507;
  await budget.updateOne(
    { _id: key },
    { $setOnInsert: { bytes: 0, ids: [] } },
    { upsert: true },
  );
  const reserved = await budget.updateOne(
    {
      _id: key,
      bytes: { $lte: imageLimitBytes - bytes },
      ids: { $ne: id },
      "ids.4095": { $exists: false },
    },
    { $inc: { bytes }, $push: { ids: id } },
  );
  if (
    reserved.modifiedCount ||
    (await budget.findOne({ _id: key, ids: id }, { projection: { _id: 1 } }))
  )
    return 200;
  return 507;
}
