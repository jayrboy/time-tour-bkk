// Admin-only read models. Dates are ISO strings and money is in baht.
import type { Translate } from "./admin/client";

export type Customer = {
  email: string;
  name: string;
  phone: string;
  locale: string;
  firstBookedAt: string;
  lastBookedAt: string;
  confirmed: number;
  cancelled: number;
  passengers: number;
  value: number;
};
export type CustomerReport = {
  items: Customer[];
  page: number;
  pageSize: number;
  summary: {
    customers: number;
    repeat: number;
    confirmed: number;
    cancelled: number;
    passengers: number;
    value: number;
    web: number;
    admin: number;
    popular: { trip: number; name: string[]; bookings: number }[];
  };
};
export type CustomerHistory = {
  total: number;
  page: number;
  pageSize: number;
  items: {
    ref: string;
    createdAt: string;
    date: string;
    days: number;
    trip: number;
    tourName: string[];
    planName?: string[];
    count: number;
    children: number;
    channel: "WEB" | "ADMIN";
    status: "CONFIRMED" | "CANCELLED";
    total: number;
  }[];
};

// Only aggregate figures leave the dashboard. Omit contact and free-text search fields.
export function customerSummaryCsv(
  summary: CustomerReport["summary"],
  filters: { from?: string; to?: string },
  lang: number,
  t: Translate,
) {
  const rows = [
    [t("Metric", "รายการ"), t("Value", "ค่า")],
    [t("Booked from", "วันที่จองตั้งแต่"), filters.from ?? ""],
    [t("Booked to", "วันที่จองถึง"), filters.to ?? ""],
    [t("Customers", "ลูกค้า"), summary.customers],
    [t("Repeat customers", "ลูกค้าจองซ้ำ"), summary.repeat],
    [t("Confirmed bookings", "รายการยืนยัน"), summary.confirmed],
    [t("Cancelled bookings", "รายการยกเลิก"), summary.cancelled],
    [t("Passengers", "จำนวนผู้เดินทาง"), summary.passengers],
    [
      t("Confirmed booking value (THB)", "มูลค่าการจองที่ยืนยัน (บาท)"),
      summary.value,
    ],
    [t("Website bookings", "จองผ่านเว็บไซต์"), summary.web],
    [t("Admin bookings", "จองผ่านเจ้าหน้าที่"), summary.admin],
    ...summary.popular.map(({ name, bookings }, index) => [
      t("Top tour ", "ทัวร์ยอดนิยม ") + (index + 1) + " · " + name[lang],
      bookings,
    ]),
  ];
  const cell = (v: string | number) =>
    typeof v === "number" ? String(v) : '"' + v.replaceAll('"', '""') + '"';
  return (
    "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n"
  );
}
