import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { zipSync } from "fflate";
import { masterTemplate, readMaster } from "../app/admin/master-excel.ts";
import {
  defaultPickups as pickups,
  defaultProvinces as provinces,
} from "../app/master-data.ts";

const values = {
  provinces,
  pickups,
  tours: [{ active: true, provinceId: "bangkok", kind: "airport" }],
};
const decode = (bytes, group) =>
  readMaster(new File([bytes], "sample.xlsx"), group, values, (en) => en);
async function modify(group, edit) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await masterTemplate(group, values[group]));
  const sheet = book.getWorksheet(group);
  edit(sheet);
  return decode(await book.xlsx.writeBuffer(), group);
}

test("Excel templates preserve both master lists, IDs, hotel and linked tours", async () => {
  for (const group of ["provinces", "pickups"]) {
    const bytes = await masterTemplate(group, values[group]);
    assert.deepEqual(await decode(bytes, group), {
      items: values[group],
      errors: [],
      changes: [],
    });
    const other = group === "provinces" ? "pickups" : "provinces";
    assert.equal((await decode(bytes, other)).errors.length, 1);
  }
});

test("Master import stages edits and additions without deleting omitted rows", async () => {
  const result = await modify("pickups", (sheet) => {
    sheet.getRow(2).values = [];
    sheet.getCell("B3").value = "Siam";
    sheet.getRow(5).values = [
      "",
      "Station",
      "สถานี",
      "Yes",
      13.81,
      100.61,
      "No",
      "Yes",
    ];
  });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.changes.map((c) => c.row),
    [3, 5],
  );
  assert.deepEqual(result.items[0], pickups[0]);
  assert.equal(result.items[1].id, "1");
  assert.equal(result.items[1].name[0], "Siam");
  assert.notEqual(pickups[1].name[0], "Siam");
  assert.match(result.items[3].id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(result.items[3].point, [13.81, 100.61]);
  assert.equal(result.items[3].extra, true);
});

test("Rows with formulas, duplicate IDs, bad coordinates or fees reject the entire import", async () => {
  const result = await modify("pickups", (sheet) => {
    sheet.getCell("B2").value = { formula: "1+2", result: 3 };
    sheet.getCell("E3").value = 99;
    sheet.getCell("G4").value = "No";
    sheet.getRow(5).values = [
      "1",
      "Victory",
      "ใหม่",
      "Yes",
      13,
      100,
      "Yes",
      "No",
    ];
    sheet.getRow(6).values = ["", "Station", "สถานี", true, 13, 100, true, true];
    sheet.getRow(7).values = ["", "OK", "ผ่าน", true, 13, 100, true, false];
  });
  assert.deepEqual(result.changes, []);
  assert.deepEqual(result.items, []);
  assert.deepEqual(
    result.errors.map((s) => s.split(" · ")[0]),
    ["Row 2", "Row 3", "Row 4", "Row 5", "Row 6"],
  );
});

test("Existing master validation still protects active tour links and identifiers", async () => {
  const locked = await modify(
    "provinces",
    (sheet) => (sheet.getCell("D3").value = "No"),
  );
  assert.match(locked.errors[0], /linked tours/i);
  const dupe = await modify(
    "provinces",
    (sheet) => (sheet.getCell("B2").value = " Bangkok "),
  );
  assert.match(dupe.errors[0], /Row 2.*duplicate/i);
  const hotel = await modify(
    "pickups",
    (sheet) => (sheet.getCell("D4").value = "No"),
  );
  assert.match(hotel.errors[0], /hotel pickup/i);
});

test("Master importer refuses malformed, oversized or excessively expanded workbooks", async () => {
  for (const bytes of [
    new Uint8Array(0),
    new Uint8Array(520 * 1024),
    zipSync({ "xl/workbook.xml": new Uint8Array(3 * 1024 * 1024) }),
  ]) {
    const result = await decode(bytes, "pickups");
    assert.ok(result.errors.length);
    assert.deepEqual(result.changes, []);
  }
});
