import { PageSizes, PDFDocument } from "pdf-lib";
import type { CustomerReport } from "../customers";

const [height, width] = PageSizes.A4;
const margin = 28;
const tableWidth = width - 2 * margin;
const bodyTop = 150;
const ink = "#153d38";
const muted = "#506b64";
const green = "#00685b";
const rule = "#d8e5de";

// Use browser text shaping for Thai. Reuse a single print-resolution canvas
// and encode one page at a time, without sending contacts to a PDF service.
export async function customerPdf(
  report: CustomerReport,
  filters: { from?: string; to?: string },
  lang: number,
): Promise<Blob> {
  const t = (en: string, th: string) => (lang ? th : en);
  const locale = t("en-GB", "th-TH");
  const date = new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Bangkok",
    dateStyle: "medium",
  });
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Bangkok",
    timeStyle: "short",
    hourCycle: "h23",
  });
  const money = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const now = new Date();
  const range =
    [
      filters.from && t("From ", "ตั้งแต่ ") + date.format(new Date(filters.from)),
      filters.to && t("To ", "ถึง ") + date.format(new Date(filters.to)),
    ]
      .filter(Boolean)
      .join("  ") || t("All booking dates", "ทุกวันที่จอง");
  const title = t("Customer report", "รายงานลูกค้า");
  const pdf = await PDFDocument.create();
  pdf.setTitle("TimeTourBKK · " + title);
  pdf.setLanguage(locale);
  const paper = document.createElement("canvas");
  const scale = 2.5;
  paper.width = Math.round(width * scale);
  paper.height = Math.round(height * scale);
  const ctx = paper.getContext("2d", { alpha: false })!;
  ctx.scale(scale, scale);
  const font = (size: number, bold = false) =>
    (bold ? "bold " : "") +
    size +
    'px Arial, Tahoma, "Noto Sans Thai", sans-serif';
  function text(
    value: string | number,
    x: number,
    y: number,
    max: number,
    size = 9,
    color = ink,
    bold = false,
    align: CanvasTextAlign = "left",
  ) {
    ctx.font = font(size, bold);
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(String(value), x, y, max);
  }
  function band(y: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(margin, y, tableWidth, h);
  }

  const graphemes = new Intl.Segmenter(locale);
  function wrap(value: string, max: number, bold = false) {
    const clean = value.trim().replace(/\s+/g, " ") || "—";
    ctx.font = font(9, bold);
    if (ctx.measureText(clean).width <= max) return [clean];
    const lines: string[] = [];
    let line = "";
    for (const { segment } of graphemes.segment(clean)) {
      if (line && ctx.measureText(line + segment).width > max) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
    return [...lines, line];
  }

  const s = report.summary;
  const metrics = [
    [t("Customers", "ลูกค้า"), s.customers],
    [t("Repeat customers", "ลูกค้าจองซ้ำ"), s.repeat],
    [t("Confirmed", "ยืนยันแล้ว"), s.confirmed],
    [t("Cancelled", "ยกเลิกแล้ว"), s.cancelled],
    [t("Passengers", "ผู้โดยสาร"), s.passengers],
    [t("Booking value (THB)", "มูลค่าการจอง (บาท)"), money.format(s.value)],
  ] as const;
  const headers = [
    "#",
    t("Customer / Email", "ลูกค้า / อีเมล"),
    t("Phone / Locale", "โทรศัพท์ / ภาษา"),
    t("First booked", "จองครั้งแรก"),
    t("Last booked", "จองล่าสุด"),
    t("Confirmed", "ยืนยันแล้ว"),
    t("Cancelled", "ยกเลิกแล้ว"),
    t("Passengers", "ผู้โดยสาร"),
    t("Value (THB)", "มูลค่า (บาท)"),
  ];
  const widths = [28, 206, 96, 84, 84, 60, 60, 62, tableWidth - 680];
  const columns = widths.map((w, i) => {
    const start = margin + widths.slice(0, i).reduce((a, b) => a + b, 0);
    const align = i === 8 ? "right" : i === 0 || i >= 5 ? "center" : "left";
    const x =
      start + (align === "right" ? w - 8 : align === "center" ? w / 2 : 6);
    return { x, align, max: w - 12 } as const;
  });
  const stamp = (iso: string) => {
    const d = new Date(iso);
    return [date.format(d), time.format(d)];
  };
  const rows = report.items.map((item, i) => {
    const name = wrap(item.name, columns[1].max, true);
    const cells = [
      [String(i + 1)],
      [...name, ...wrap(item.email, columns[1].max)],
      [
        ...wrap(item.phone, columns[2].max),
        ...wrap(item.locale, columns[2].max),
      ],
      stamp(item.firstBookedAt),
      stamp(item.lastBookedAt),
      [String(item.confirmed)],
      [String(item.cancelled)],
      [String(item.passengers)],
      [money.format(item.value)],
    ];
    const h = 11 * Math.max(...cells.map((cell) => cell.length)) + 12;
    return { h, cells, nameLines: name.length };
  });
  const pages: (typeof rows)[] = [[]];
  let bottom = bodyTop;
  for (const row of rows) {
    if (bottom + row.h > height - 42) {
      pages.push([]);
      bottom = bodyTop;
    }
    pages[pages.length - 1].push(row);
    bottom += row.h;
  }

  for (const [pageIndex, items] of pages.entries()) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    text("TimeTourBKK", margin, 39, 110, 15, green, true);
    text(title, margin + 116, 39, 290, 17, ink, true);
    text(range, width - margin, 30, 342, 10, ink, true, "right");
    text(
      t("Exported ", "ส่งออกเมื่อ ") +
        date.format(now) +
        " · " +
        time.format(now) +
        " (UTC+7)",
      width - margin,
      45,
      342,
      9,
      muted,
      false,
      "right",
    );
    band(59, 53, "#edf6f2");
    metrics.forEach(([label, value], i) => {
      const x = margin + 13 + i * 120;
      const max = i === 5 ? tableWidth - 626 : 100;
      text(label, x, 78, max, 9, muted);
      text(value, x, 99, max, 15, green, true);
    });
    band(bodyTop - 25, 25, green);
    headers.forEach((label, i) => {
      const { x, max, align } = columns[i];
      text(label, x, bodyTop - 9, max, 8.5, "#ffffff", true, align);
    });
    let y = bodyTop;
    for (const [i, row] of items.entries()) {
      if (i % 2) band(y, row.h, "#f5f9f7");
      row.cells.forEach((lines, col) => {
        const { x, max, align } = columns[col];
        lines.forEach((line, j) => {
          const name = col === 1 && j < row.nameLines;
          const color = col === 8 ? green : name || (!j && col) ? ink : muted;
          text(
            line,
            x,
            y + 14 + j * 11,
            max,
            9,
            color,
            name || col === 8,
            align,
          );
        });
      });
      y += row.h;
      band(y - 0.5, 0.5, rule);
    }
    band(height - 35, 0.7, rule);
    text(
      t(
        "Private customer data · Bangkok time · Value includes confirmed bookings only",
        "ข้อมูลส่วนบุคคลของลูกค้า · เวลาไทย · มูลค่ารวมเฉพาะการจองที่ยืนยันแล้ว",
      ),
      margin,
      height - 18,
      600,
      8.5,
      muted,
    );
    text(
      t("Page ", "หน้า ") + (pageIndex + 1) + " / " + pages.length,
      width - margin,
      height - 18,
      120,
      9,
      green,
      true,
      "right",
    );
    const blob = await new Promise<Blob>((resolve, reject) => {
      paper.toBlob(
        (image) =>
          image ? resolve(image) : reject(Error("PDF image unavailable")),
        "image/jpeg",
        0.94,
      );
    });
    const page = pdf.addPage([width, height]);
    page.drawImage(await pdf.embedJpg(await blob.arrayBuffer()), {
      width,
      height,
    });
  }
  paper.width = 0;
  const bytes = await pdf.save();
  return new Blob([bytes.slice().buffer], { type: "application/pdf" });
}
