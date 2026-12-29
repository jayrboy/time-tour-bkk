import type { Row, Worksheet } from "exceljs";
import ExcelJS from "exceljs/dist/exceljs.min.js";
import type { CustomerReport } from "../customers";

const ink = "143D38";
const teal = "00685B";
const moneyFormat = "#,##0.00;[Red](#,##0.00);0.00";
function band(row: Row, bg: string, color = ink, bold = false, size = 11) {
  row.height = size > 12 ? 34 : 25;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF" + bg },
    };
    cell.font = { name: "Tahoma", size, bold, color: { argb: "FF" + color } };
    cell.alignment = {
      vertical: "middle",
      indent: 1,
      horizontal: typeof cell.value === "number" ? "right" : "left",
    };
  });
}
function title(
  sheet: Worksheet,
  label: string,
  range: string,
  columns: number,
) {
  for (const [index, text] of ["TimeTourBKK   /   " + label, range].entries()) {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, columns);
    if (!index) band(row, ink, "FFFFFF", true, 15);
    else band(row, "E6F3EF", ink);
  }
  sheet.views = [{ state: "frozen", ySplit: 3, showGridLines: false }];
  sheet.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:3",
  };
  sheet.headerFooter.oddFooter = "&LTimeTourBKK&R&P / &N";
}

// Excel stores a local wall time without a time zone. Booking filters use Bangkok (UTC+7).
const bangkok = (iso: string) => new Date(Date.parse(iso) + 7 * 3600000);

export async function customerExcel(
  report: CustomerReport,
  filters: { from?: string; to?: string },
  lang: number,
) {
  const t = (en: string, th: string) => (lang ? th : en);
  const summary = report.summary;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TimeTourBKK";
  const range =
    [
      filters.from && t("From ", "ตั้งแต่ ") + filters.from,
      filters.to && t("To ", "ถึง ") + filters.to,
    ]
      .filter(Boolean)
      .join("   ") || t("All booking dates", "ทุกวันที่จอง");
  const period =
    range + "    ·    " + t("Bangkok time", "เวลาไทย") + " (UTC+7)";
  const list = workbook.addWorksheet(t("Customers", "ลูกค้า"));
  list.columns = [8, 32, 40, 22, 16, 23, 23, 16, 16, 16, 23].map((width) => ({
    width,
  }));
  title(
    list,
    t("Customer report", "รายงานลูกค้า") + "   ·   " + summary.customers,
    period,
    11,
  );
  band(
    list.addRow([
      "#",
      t("Name", "ชื่อ"),
      t("Email", "อีเมล"),
      t("Phone", "โทรศัพท์"),
      t("Locale", "ภาษา"),
      t("First booked", "จองครั้งแรก"),
      t("Last booked", "จองล่าสุด"),
      t("Confirmed", "ยืนยันแล้ว"),
      t("Cancelled", "ยกเลิก"),
      t("Passengers", "ผู้โดยสาร"),
      t("Value (THB)", "มูลค่า (บาท)"),
    ]),
    teal,
    "FFFFFF",
    true,
  );
  report.items.forEach((customer, i) => {
    // Values from customers remain literal text, even for leading +, = or zero.
    const row = list.addRow([
      i + 1,
      customer.name,
      customer.email,
      customer.phone,
      customer.locale,
      bangkok(customer.firstBookedAt),
      bangkok(customer.lastBookedAt),
      customer.confirmed,
      customer.cancelled,
      customer.passengers,
      customer.value,
    ]);
    band(row, i % 2 ? "F1F7F5" : "FFFFFF");
    for (const col of [2, 3, 4, 5]) row.getCell(col).numFmt = "@";
    for (const col of [6, 7]) row.getCell(col).numFmt = "yyyy-mm-dd hh:mm";
    row.getCell(11).numFmt = moneyFormat;
  });
  list.autoFilter = { from: "A3", to: "K" + list.rowCount };
  const sheet = workbook.addWorksheet(t("Summary", "สรุป"));
  sheet.columns = [{ width: 57 }, { width: 27 }];
  title(sheet, t("Booking summary", "สรุปการจอง"), period, 2);
  band(
    sheet.addRow([t("Metric", "รายการ"), t("Value", "ค่า")]),
    teal,
    "FFFFFF",
    true,
  );
  for (const values of [
    [t("Customers", "ลูกค้า"), summary.customers],
    [t("Repeat customers", "ลูกค้าจองซ้ำ"), summary.repeat],
    [t("Confirmed bookings", "ยืนยันแล้ว"), summary.confirmed],
    [t("Cancelled bookings", "ยกเลิกแล้ว"), summary.cancelled],
    [t("Passengers", "ผู้โดยสาร"), summary.passengers],
    [t("Website bookings", "จองผ่านเว็บไซต์"), summary.web],
    [t("Staff bookings", "จองผ่านเจ้าหน้าที่"), summary.admin],
  ])
    band(sheet.addRow(values), sheet.rowCount % 2 ? "FFFFFF" : "F1F7F5");
  const total = sheet.addRow([
    t("Confirmed value (THB)", "มูลค่าการจองที่ยืนยัน (บาท)"),
    summary.value,
  ]);
  band(total, "DCEFE9", teal, true);
  total.getCell(2).numFmt = moneyFormat;
  if (summary.popular.length) {
    sheet.addRow([]);
    band(
      sheet.addRow([
        t("Top tours", "ทัวร์ยอดนิยม"),
        t("Confirmed bookings", "จำนวนการจองที่ยืนยัน"),
      ]),
      teal,
      "FFFFFF",
      true,
    );
    for (const tour of summary.popular)
      band(
        sheet.addRow([tour.name[lang], tour.bookings]),
        sheet.rowCount % 2 ? "FFFFFF" : "F1F7F5",
      );
  }
  return new Blob([new Uint8Array(await workbook.xlsx.writeBuffer())], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
