import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { trips } from "../app/trips.ts";
import { tourImagePattern } from "../app/tour-catalog.ts";
import { GET } from "../app/api/covers/[slug]/route.ts";

const cover = (slug) =>
  GET(new Request("https://example.test/api/covers/" + slug), {
    params: Promise.resolve({ slug }),
  });

test("catalog covers render distinct landscape images", async () => {
  const images = new Set();
  for (const { image } of trips.filter((t) =>
    t.image.startsWith("/api/covers/"),
  )) {
    assert.match(image, tourImagePattern);
    const response = await cover(image.split("/").at(-1));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^image\/svg\+xml/);
    const svg = await response.text();
    assert.doesNotMatch(svg, /<script|<image|<foreignObject|<text/i);
    const pixels = await sharp(Buffer.from(svg)).resize(80).png().toBuffer();
    images.add(pixels.toString("base64"));
  }
  assert.equal(images.size, 8);
});

test("cover route rejects unknown slugs", async () => {
  for (const slug of ["invalid", "constructor", "__proto__", "hua-hin.svg"])
    assert.equal((await cover(slug)).status, 404);
});
