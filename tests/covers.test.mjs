import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { photo } from "../app/passenger/model.ts";
import { trips } from "../app/trips.ts";
import { tourImagePattern } from "../app/tour-catalog.ts";
import { GET } from "../app/api/covers/[slug]/route.ts";

const cover = (slug) =>
  GET(new Request("https://example.test/api/covers/" + slug), {
    params: Promise.resolve({ slug }),
  });

test("catalog covers resolve to distinct landscape WebP files", async () => {
  const images = new Set();
  for (const tour of trips.filter((t) => t.image.startsWith("/api/covers/"))) {
    assert.match(tour.image, tourImagePattern);
    const slug = tour.image.split("/").at(-1);
    const path = photo(tour);
    assert.equal(path, `/covers/${slug}.webp`);
    const data = await readFile(new URL("../public" + path, import.meta.url));
    const { format, width, height } = await sharp(data).metadata();
    assert.equal(format, "webp");
    const ratio = slug === "ko-kret" ? 3 / 2 : 16 / 9;
    assert.ok(width >= 960 && Math.abs(width / height - ratio) < 0.01);
    const pixels = await sharp(data).resize(80).raw().toBuffer();
    images.add(pixels.toString("base64"));

    const response = await cover(slug);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("location"), path);
  }
  assert.equal(images.size, 10);
});

test("new location photos include public credits and a portrait of Luang Pho To", async () => {
  const credits = await readFile(
    new URL("../public/covers/photo-credits.txt", import.meta.url),
    "utf8",
  );
  for (const image of [...trips[0].gallery, trips[11].image, trips[12].image]) {
    const slug = image.split("/").at(-1);
    const path = photo({ image });
    assert.equal((await cover(slug)).headers.get("location"), path);
    assert.ok(credits.includes(slug + ".webp"));
    const data = await readFile(new URL("../public" + path, import.meta.url));
    const { width, height, format } = await sharp(data).metadata();
    assert.equal(format, "webp");
    assert.equal(height > width, slug === "phanan-choeng");
  }
});

test("the original photos and uploaded replacements keep their URLs", () => {
  assert.deepEqual(trips.slice(0, 3).map(photo), [
    "/ayutthaya.webp",
    "/bangkok.jpg",
    "/pattaya.webp",
  ]);
  const image = "/api/tour-images/" + "a".repeat(64);
  assert.equal(photo({ ...trips[3], image }), image);
});

test("cover route rejects unknown slugs", async () => {
  for (const slug of ["invalid", "constructor", "__proto__", "hua-hin.svg"])
    assert.equal((await cover(slug)).status, 404);
});
