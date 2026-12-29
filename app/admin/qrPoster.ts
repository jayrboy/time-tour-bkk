// Positions are measured from the top left of the A4 artwork in PDF points.
// Both the on-screen overlay and exported document use these measurements.
export const poster = {
  width: 595.276,
  height: 841.89,
  qr: { left: 33, top: 220, size: 184 },
  host: { left: 250, baseline: 405, font: 11 },
};

let master: Promise<ArrayBuffer> | undefined;

function artwork() {
  master ??= fetch("/print/day-trips.pdf")
    .then((response) => {
      if (!response.ok) throw Error("Poster template unavailable");
      return response.arrayBuffer();
    })
    .catch((error) => {
      master = undefined;
      throw error;
    });
  return master;
}

export async function createPoster(url: string, png: string) {
  const [{ PDFDocument, StandardFonts, PDFHexString, rgb }, template] =
    await Promise.all([import("pdf-lib"), artwork()]);
  const destination = new URL(url);
  const document = await PDFDocument.load(template);
  const page = document.getPage(0);
  const { qr, host } = poster;
  const bottom = page.getHeight() - qr.top - qr.size;
  const code = await document.embedPng(png);
  page.drawImage(code, {
    x: qr.left,
    y: bottom,
    width: qr.size,
    height: qr.size,
  });

  // Show the actual domain even on printed copies. Keep private query values off the page.
  const font = await document.embedFont(StandardFonts.HelveticaBold);
  const label = destination.host;
  if (label.length <= 32 && font.widthOfTextAtSize(label, host.font) <= 310) {
    page.drawText(label, {
      x: host.left,
      y: page.getHeight() - host.baseline,
      size: host.font,
      font,
      color: rgb(0, 0.4, 0.35),
    });
  }
  // The URL serializer escapes Unicode. A PDF hex string safely preserves
  // parentheses, fragments and other URL punctuation within the link annotation.
  const uri = Array.from(new TextEncoder().encode(destination.href), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const link = document.context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [qr.left, bottom, qr.left + qr.size, bottom + qr.size],
    Border: [0, 0, 0],
    A: { Type: "Action", S: "URI", URI: PDFHexString.of(uri) },
  });
  page.node.addAnnot(document.context.register(link));
  const bytes = await document.save();
  return new Blob([bytes.slice().buffer], { type: "application/pdf" });
}
