import { Binary } from "mongodb";
import { db } from "./db";
import type { CatalogTour } from "../tour-catalog";

export const tourImages = db.collection<{
  _id: string;
  data: Binary;
  createdAt: Date;
  actor: string;
}>("tourImages");

export async function checkTourImages(tours: CatalogTour[]) {
  const ids = [
    ...new Set(
      tours
        .flatMap(({ image, gallery }) => [image, ...gallery])
        .filter((path) => path.startsWith("/api/tour-images/"))
        .map((path) => path.split("/").at(-1)!),
    ),
  ];
  if (
    ids.length &&
    (await tourImages.countDocuments({ _id: { $in: ids } })) !== ids.length
  )
    throw Error("INVALID");
}
