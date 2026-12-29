import ExcelJS from "exceljs/dist/exceljs.min.js";
import { unzipSync, zipSync } from "fflate";
import { masterValidation, type MasterItem, type Pickup } from "../master-data";
import type { Values } from "../server/settings";
import type { Translate } from "./client";

export type MasterGroup = "provinces" | "pickups";
type Entry = MasterItem | Pickup;
type Source = Pick<Values, "provinces" | "pickups" | "tours">;
type Change = { row: number; before?: Entry; after: Entry };
export type ImportPreview = {
  items: Entry[];
  changes: Change[];
  errors: string[];
};

const columns = (group: MasterGroup) => [
  "id",
  "name_en",
  "name_th",
  "active",
  ...(group === "pickups"
    ? ["latitude", "longitude", "bangkok", "extra_fee"]
    : []),
];
const yes = (value: boolean) => (value ? "Yes" : "No");
const isPickup = (item: Entry): item is Pickup => "point" in item;

function cells(item: Entry) {
  return [
    item.id,
    ...item.name,
    yes(item.active),
    ...(isPickup(item)
      ? [
          ...item.point.map((n) => (Number.isFinite(n) ? n : null)),
          yes(item.bangkok),
          yes(item.extra),
        ]
      : []),
  ];
}

function duplicate(a: Entry, b: Entry) {
  if (a.id === b.id) return false;
  const matches = (name: string, i: number) =>
    name.trim().toLowerCase() === b.name[i].trim().toLowerCase();
  return a.active && b.active ? a.name.some(matches) : a.name.every(matches);
}

function bodyStyle(row: ExcelJS.Row, guide = false) {
  row.height = guide ? 50 : 25;
  row.font = {
    name: "Tahoma",
    size: guide ? 11 : 10,
    color: { argb: "FF153D38" },
  };
  row.alignment = { vertical: "middle", indent: 1, wrapText: guide };
  if (row.number % 2 === 0)
    row.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEAF5F0" },
    };
}

function heading(sheet: ExcelJS.Worksheet, labels: string[], widths: number[]) {
  sheet.columns = labels.map((header, i) => ({ header, width: widths[i] }));
  const row = sheet.getRow(1);
  row.height = 28;
  row.font = {
    name: "Tahoma",
    bold: true,
    size: 11,
    color: { argb: "FFFFFFFF" },
  };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF00685B" },
  };
  row.alignment = { vertical: "middle", indent: 1 };
}

export async function masterTemplate(group: MasterGroup, entries: Entry[]) {
  const book = new ExcelJS.Workbook();
  book.creator = "TimeTourBKK";
  const sheet = book.addWorksheet(group, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  const pickups = group === "pickups";
  const labels = columns(group);
  heading(sheet, labels, [40, 38, 42, 15, 16, 16, 15, 15]);
  sheet.autoFilter = {
    from: "A1",
    to: (pickups ? "H" : "D") + (entries.length + 1),
  };
  for (const item of entries) bodyStyle(sheet.addRow(cells(item)));
  for (let index = 2; index <= 101; index++) {
    sheet.getCell(index, 1).numFmt = "@";
    for (const column of pickups ? [4, 7, 8] : [4]) {
      sheet.getCell(index, column).dataValidation = {
        type: "list",
        formulae: ['"Yes,No"'],
        showErrorMessage: true,
        error: "Choose Yes or No / เลือก Yes หรือ No",
      };
    }
  }

  const guide = book.addWorksheet("Instructions");
  heading(
    guide,
    ["TimeTourBKK · วิธีกรอก", "TimeTourBKK · Instructions"],
    [66, 66],
  );
  const notes = [
    [
      "กรอกข้อมูลในชีต " + group + " ตามหัวตารางเดิม สูงสุด 100 รายการ",
      "Use the " +
        group +
        " sheet. Keep the headers and limit the list to 100 entries.",
    ],
    [
      "แก้ไขแถวเดิมโดยคง id ไว้ เว้น id ว่างเพื่อเพิ่มรายการใหม่",
      "Keep each existing id. Leave id blank to add a new entry.",
    ],
    [
      "กรอกชื่ออังกฤษใน name_en และชื่อไทยใน name_th ภาษาละไม่เกิน 160 ตัวอักษร ห้ามใช้สูตร",
      "Enter both names in name_en and name_th. Use up to 160 characters per name and no formulas.",
    ],
    [
      "active ใช้ Yes เพื่อแสดง หรือ No เพื่อซ่อน แถวที่ไม่ได้ส่งมาจะคงเดิม",
      "Set active to Yes to show an entry or No to hide it. Omitted rows remain unchanged.",
    ],
    ...(pickups
      ? [
          [
            "กรอก latitude และ longitude เป็นองศาทศนิยม ห้ามเปลี่ยนพิกัดแถว hotel",
            "Use decimal degrees for latitude and longitude. Keep hotel coordinates unchanged.",
          ],
          [
            "จุดรับในกรุงเทพฯ ให้เลือก bangkok เป็น Yes และ extra_fee เป็น No",
            "For Bangkok pickups, choose Yes for bangkok and No for extra_fee.",
          ],
        ]
      : []),
    [
      "ตรวจสอบตัวอย่างก่อนนำเข้า แล้วกรอกเหตุผลเพื่อบันทึกร่างหรือเผยแพร่",
      "Review the import, apply it to the editor and enter a reason before saving a draft or publishing.",
    ],
  ];
  for (const note of notes) bodyStyle(guide.addRow(note), true);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

// Repack bounded XML parts before handing off to the workbook reader. The
// application only accepts small, plain data sheets and never needs macros.
function safeArchive(bytes: ArrayBuffer) {
  let budget = 2 * 1024 * 1024;
  let count = 0;
  const parts = unzipSync(new Uint8Array(bytes), {
    filter({ name, size, originalSize }) {
      budget -= Math.max(size, originalSize);
      if (
        ++count > 64 ||
        budget < 0 ||
        /(?:\.\.|\\|\.bin$|externalLinks)/i.test(name)
      )
        throw Error("Invalid template");
      return (
        /^(?:xl\/|_rels\/|\[Content_Types\])/.test(name) &&
        /\.(xml|rels)$/.test(name)
      );
    },
  });
  if (!parts["xl/workbook.xml"] || !parts["[Content_Types].xml"])
    throw Error("Invalid workbook");
  return zipSync(parts, { level: 0 }).slice().buffer;
}

function flag(value: string) {
  if (/^(yes|true|1|ใช่)$/i.test(value)) return true;
  if (/^(no|false|0|ไม่ใช่)$/i.test(value)) return false;
}
const coordinate = (v: string) =>
  /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : NaN;

export async function readMaster(
  file: Pick<File, "name" | "size" | "arrayBuffer">,
  group: MasterGroup,
  values: Source,
  t: Translate,
): Promise<ImportPreview> {
  const items: Entry[] = [...values[group]];
  const changes: Change[] = [];
  const errors: string[] = [];
  const fail = (message: string) => ({
    items: [],
    changes: [],
    errors: [message],
  });
  if (!/\.xlsx$/i.test(file.name) || !file.size || file.size > 512 * 1024)
    return fail(
      t(
        "Choose an .xlsx template up to 512 KiB.",
        "ใช้ไฟล์แม่แบบ .xlsx ขนาดไม่เกิน 512 KiB",
      ),
    );
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(safeArchive(await file.arrayBuffer()), {
      ignoreNodes: [
        "dataValidations",
        "mergeCells",
        "conditionalFormatting",
        "drawing",
        "extLst",
      ],
    });
  } catch {
    return fail(
      t(
        "Cannot read this file. Use a fresh Excel template.",
        "อ่านไฟล์ไม่ได้ กรุณาใช้ไฟล์แม่แบบ Excel ใหม่",
      ),
    );
  }
  const sheet = book.getWorksheet(group);
  const header = columns(group);
  if (
    !sheet ||
    sheet.rowCount > 1000 ||
    sheet.actualRowCount > 101 ||
    header.some((key, i) => sheet.getCell(1, i + 1).value !== key) ||
    sheet.getRow(1).cellCount > header.length
  )
    return fail(
      t(
        "Use the template for this tab with its original columns and up to 100 entries.",
        "ใช้แม่แบบของแท็บนี้ คงหัวตารางเดิมและกรอกไม่เกิน 100 รายการ",
      ),
    );

  const ids = new Set<string>();
  sheet.eachRow((row, n) => {
    if (n === 1) return;
    const problem = (en: string, th: string) => {
      errors.push(t("Row ", "แถว ") + n + " · " + t(en, th));
    };
    if (row.cellCount > header.length)
      return problem(
        "Remove values outside the template columns.",
        "พบข้อมูลเกินคอลัมน์ของแม่แบบ",
      );
    const cellsInRow = header.map((_, i) => row.getCell(i + 1).value);
    if (
      cellsInRow.some(
        (v) =>
          v !== null && !["string", "number", "boolean"].includes(typeof v),
      )
    )
      return problem(
        "Use plain values only, without formulas or links.",
        "ใช้ค่าธรรมดา ห้ามใส่สูตรหรือลิงก์",
      );
    const fields = cellsInRow.map((v) => String(v ?? "").trim());
    if (!fields.some(Boolean)) return;
    const [id, en, th, enabled, lat, lng, city, charge] = fields;
    const index = items.findIndex((item) => item.id === id);
    const before = items[index];
    if (id && (!before || ids.has(id)))
      return problem(
        "Unknown or repeated id. Leave it blank for a new entry.",
        "รหัสไม่ถูกต้องหรือซ้ำกัน เว้นรหัสว่างสำหรับรายการใหม่",
      );
    if (id) ids.add(id);
    if (!en || !th || Math.max(en.length, th.length) > 160)
      return problem(
        "Enter both names, up to 160 characters each.",
        "กรอกชื่อทั้งสองภาษา ภาษาละไม่เกิน 160 ตัวอักษร",
      );
    const active = flag(enabled);
    const bangkok = flag(city),
      extra = flag(charge);
    if (
      active === undefined ||
      (group === "pickups" && (bangkok === undefined || extra === undefined))
    )
      return problem(
        "Use Yes or No in all choice columns.",
        "เลือก Yes หรือ No ในช่องตัวเลือกให้ครบ",
      );
    let after: Entry = {
      id: id || crypto.randomUUID(),
      name: [en, th],
      active,
    };
    if (group === "pickups") {
      const point: [number, number] = [coordinate(lat), coordinate(lng)];
      if (!(Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180))
        return problem(
          "Check latitude and longitude.",
          "ตรวจสอบละติจูดและลองจิจูด",
        );
      if (bangkok && extra)
        return problem(
          "Bangkok pickups are free.",
          "จุดรับในกรุงเทพฯ ต้องไม่คิดค่ารับพิเศษ",
        );
      if (
        id === "hotel" &&
        (!bangkok ||
          !isPickup(before) ||
          point.some((v, i) => v !== before.point[i]))
      )
        return problem(
          "Keep the Bangkok hotel location unchanged.",
          "ห้ามเปลี่ยนตำแหน่งโรงแรมในกรุงเทพฯ",
        );
      after = { ...after, point, bangkok: !!bangkok, extra: !!extra };
    }
    const next = cells(after);
    if (before && cells(before).every((v, i) => v === next[i])) return;
    changes.push({ row: n, before, after });
    if (before) items[index] = after;
    else items.push(after);
  });

  for (const { row, after } of changes) {
    if (items.some((other) => duplicate(other, after)))
      errors.push(
        t("Row ", "แถว ") +
          row +
          " · " +
          t("Duplicate name.", "ชื่อซ้ำกับรายการอื่น"),
      );
  }
  if (errors.length) return { items: [], changes: [], errors };
  const validation = masterValidation(
    group === "provinces" ? items : values.provinces,
    group === "pickups" && items.every(isPickup) ? items : values.pickups,
    values.tours,
  );
  if (validation) return fail(t(validation[0], validation[1]));
  return { items, changes, errors };
}
