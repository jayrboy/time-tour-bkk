import { db } from "./db";
import config from "./communication.json";
import type { Sign } from "../platform";
import { z } from "zod";
import { current } from "./settings";
const signs = db.collection<Sign & { _id: string }>("signs");
const seeds = config.qr.examples.map((s) => ({
  code: s.code,
  enabled: s.enabled,
  label: [s.label["en-GB"], s.label["th-TH"]],
  location: "",
  trip: 0,
  destination: s.destination,
  startsAt: "",
  expiresAt: "",
}));
export async function allSigns() {
  const byCode = new Map<string, Sign>(seeds.map((s) => [s.code, s]));
  for (const row of await signs.find({}, { projection: { _id: 0 } }).toArray())
    byCode.set(row.code, row);
  return [...byCode.values()];
}
export async function readSign(code: string) {
  return (
    (await signs.findOne({ _id: code })) ?? seeds.find((s) => s.code === code)
  );
}
const time = z.union([z.literal(""), z.iso.datetime()]);
export async function saveSign(input: unknown) {
  const value = z
    .strictObject({
      code: z.string().regex(/^[a-z0-9-]{3,60}$/),
      location: z.string().max(120),
      enabled: z.boolean(),
      label: z.array(z.string().trim().min(1).max(100)).length(2),
      destination: z.enum(["HOME", "TOURS", "TOUR_DETAIL", "MY_TRIP", "CHAT"]),
      trip: z.int().nonnegative(),
      startsAt: time,
      expiresAt: time,
    })
    .parse(input);
  if (!(await current()).values.tours[value.trip]) throw Error("INVALID");
  if (value.startsAt && value.expiresAt && value.startsAt >= value.expiresAt)
    throw Error("INVALID");
  await signs.updateOne({ _id: value.code }, { $set: value }, { upsert: true });
  return value.code;
}
