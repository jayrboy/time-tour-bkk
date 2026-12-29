"use client";

import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  TextField,
} from "@mui/material";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  customerSummaryCsv,
  type Customer,
  type CustomerHistory,
  type CustomerReport,
} from "../customers";
import { money, travelDates } from "../passenger/model";
import { localTime } from "../platform";
import { api, useAdmin, useReport } from "./client";
import { AdminTable } from "./AdminTable";
import { fileAudit } from "./file-audit";
import styles from "./Customers.module.css";

type Filters = { search?: string; from?: string; to?: string };

async function allCustomers(
  query: Filters,
  requestId: string,
  expected: number,
  cancelled: () => boolean,
) {
  const emails = new Set<string>();
  const items: Customer[] = [];
  for (let page = 1; ; page++) {
    if (cancelled()) throw Error("CANCELLED");
    const part = await api<CustomerReport>("customers", {
      ...query,
      page,
      export: true,
      requestId,
    });
    if (
      part.page !== page ||
      part.summary.customers !== expected ||
      !part.items.length
    )
      throw Error("STALE");
    for (const item of part.items) {
      if (emails.has(item.email)) throw Error("STALE");
      emails.add(item.email);
      items.push(item);
    }
    if (items.length === expected) return { ...part, items };
    if (items.length > expected || part.items.length !== part.pageSize)
      throw Error("STALE");
  }
}

function RequestStatus({
  loading,
  retry,
}: {
  loading: boolean;
  retry: () => void;
}) {
  const { t } = useAdmin();
  return loading ? (
    <LinearProgress aria-label={t("Loading", "กำลังโหลด")} />
  ) : (
    <Alert
      severity="error"
      action={
        <Button color="inherit" onClick={retry}>
          {t("Retry", "ลองอีกครั้ง")}
        </Button>
      }
    >
      {t("Could not load booking data.", "โหลดข้อมูลการจองไม่สำเร็จ")}
    </Alert>
  );
}

function Pages({
  page,
  pageSize,
  total,
  select,
}: {
  page: number;
  pageSize: number;
  total: number;
  select: (value: number) => void;
}) {
  const { t } = useAdmin();
  const max = Math.max(1, Math.ceil(total / pageSize));
  if (max === 1 && page === 1) return null;
  return (
    <div className={styles.pager}>
      <IconButton
        aria-label={t("Previous page", "หน้าก่อนหน้า")}
        disabled={page <= 1}
        onClick={() => select(page - 1)}
      >
        <ChevronLeft />
      </IconButton>
      <span aria-live="polite">
        {t("Page ", "หน้า ")}
        {page} / {max}
      </span>
      <IconButton
        aria-label={t("Next page", "หน้าถัดไป")}
        disabled={page >= max}
        onClick={() => select(page + 1)}
      >
        <ChevronRight />
      </IconButton>
    </div>
  );
}

function Summary({ s }: { s: CustomerReport["summary"] }) {
  const { t, lang } = useAdmin();
  const count = (n: number) => n.toLocaleString(lang ? "th-TH" : "en-GB");
  const channels = s.web + s.admin;
  const webPercent = channels ? Math.round((100 * s.web) / channels) : 0;
  const peak = Math.max(1, ...s.popular.map((item) => item.bookings));
  return (
    <>
      <dl className={styles.metrics}>
        <div>
          <dt>{t("Customers", "ลูกค้า")}</dt>
          <dd>{count(s.customers)}</dd>
          <dd>
            {t("Repeat", "จองซ้ำ")} · {count(s.repeat)}
          </dd>
        </div>
        <div>
          <dt>{t("Confirmed", "ยืนยันแล้ว")}</dt>
          <dd>{count(s.confirmed)}</dd>
          <dd>
            {t("Passengers", "ผู้โดยสาร")} · {count(s.passengers)}
          </dd>
        </div>
        <div>
          <dt>{t("Cancelled", "ยกเลิกแล้ว")}</dt>
          <dd>{count(s.cancelled)}</dd>
          <dd>
            {t("All bookings", "การจองทั้งหมด")} ·{" "}
            {count(s.confirmed + s.cancelled)}
          </dd>
        </div>
        <div>
          <dt>{t("Booking value", "มูลค่าการจอง")}</dt>
          <dd>{money(s.value, lang)}</dd>
          <dd>{t("Confirmed bookings only", "เฉพาะรายการที่ยืนยันแล้ว")}</dd>
        </div>
      </dl>
      {s.customers > 0 && (
        <div className={styles.charts}>
          <section className={styles.box}>
            <h2>{t("Popular tours", "ทัวร์ยอดนิยม")}</h2>
            <small>
              {t("Top 5 by confirmed bookings", "5 อันดับตามจำนวนการจองที่ยืนยันแล้ว")}
            </small>
            {!s.popular.length ? (
              <p>{t("No confirmed bookings", "ยังไม่มีการจองที่ยืนยันแล้ว")}</p>
            ) : (
              <ol className={styles.ranking}>
                {s.popular.map((item) => (
                  <li key={item.trip}>
                    <div className={styles.line}>
                      <span>{item.name[lang]}</span>
                      <b>{count(item.bookings)}</b>
                    </div>
                    <div className={styles.bar} aria-hidden="true">
                      <span
                        style={{ width: (100 * item.bookings) / peak + "%" }}
                      />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className={styles.box}>
            <h2>{t("Booking channels", "ช่องทางการจอง")}</h2>
            <small>{t("Confirmed bookings", "การจองที่ยืนยันแล้ว")}</small>
            <div
              className={styles.split}
              aria-hidden="true"
              data-empty={!channels}
            >
              <span style={{ width: webPercent + "%" }} />
            </div>
            <div className={styles.line}>
              <span>{t("Website", "เว็บไซต์")}</span>
              <strong>
                {count(s.web)} · {webPercent}%
              </strong>
            </div>
            <div className={styles.line}>
              <span>{t("Admin", "เจ้าหน้าที่")}</span>
              <strong>
                {count(s.admin)} · {channels ? 100 - webPercent : 0}%
              </strong>
            </div>
            <small>
              {t(
                "Repeat customers have at least two confirmed bookings in these results. Booking value is independent of payment status.",
                "ลูกค้าจองซ้ำมีอย่างน้อย 2 รายการที่ยืนยันแล้วในผลลัพธ์นี้ มูลค่าการจองรวมทั้งรายการที่ชำระแล้วและยังไม่ได้ชำระ",
              )}
            </small>
          </section>
        </div>
      )}
    </>
  );
}

function BookingHistory({
  customer,
  close,
}: {
  customer: Customer;
  close: () => void;
}) {
  const { t, lang } = useAdmin();
  const [query, setQuery] = useState({ page: 1, email: customer.email });
  const { loading, data } = useReport<CustomerHistory>(
    "customerHistory",
    query,
  );
  const title = t("Booking history", "ประวัติการจอง");
  const columns = [
    t("Booking", "เลขจอง"),
    t("Trip", "ทริป"),
    t("Travel", "เดินทาง"),
    t("Passengers", "ผู้โดยสาร"),
    t("Total", "ยอดสุทธิ"),
    t("Booked", "จองเมื่อ"),
  ];
  return (
    <Dialog
      open
      onClose={close}
      fullWidth
      maxWidth="md"
      aria-labelledby="booking-history"
      slotProps={{
        paper: { sx: { m: 1.5, width: "calc(100% - 24px)", borderRadius: 3 } },
      }}
    >
      <div className={styles.line}>
        <DialogTitle id="booking-history">{title}</DialogTitle>
        <IconButton
          aria-label={t("Close", "ปิด")}
          onClick={close}
          sx={{ mr: 1.5 }}
        >
          <X />
        </IconButton>
      </div>
      <DialogContent dividers className={styles.history} key={query.page}>
        <strong>{customer.name}</strong>
        <p>
          {customer.email}
          {customer.phone && " · " + customer.phone}
        </p>
        <small>
          {t(
            "All dates, including cancelled bookings",
            "ทุกช่วงเวลา รวมรายการที่ยกเลิกแล้ว",
          )}
          {data && " · " + data.total}
        </small>
        {!data ? (
          <RequestStatus
            loading={loading}
            retry={() => setQuery({ ...query })}
          />
        ) : !data.items.length ? (
          <p>{t("No bookings found", "ไม่พบรายการจอง")}</p>
        ) : (
          <AdminTable title={title} columns={columns}>
            {data.items.map((item) => (
              <tr key={item.ref}>
                <th scope="row" data-label={columns[0]}>
                  <div>{item.ref}</div>
                  <span
                    className="tt-status"
                    data-tone={
                      item.status === "CONFIRMED" ? "success" : "neutral"
                    }
                  >
                    {item.status === "CONFIRMED"
                      ? t("Confirmed", "ยืนยันแล้ว")
                      : t("Cancelled", "ยกเลิกแล้ว")}
                  </span>
                </th>
                <td data-label={columns[1]}>
                  <strong>{item.tourName[lang]}</strong>
                  {item.planName && <p>{item.planName[lang]}</p>}
                </td>
                <td data-label={columns[2]}>
                  {travelDates(item.date, item.days, lang)}
                </td>
                <td data-label={columns[3]}>
                  {item.count}{" "}
                  <span className="tt-subline">
                    {t("Children", "เด็ก")} {item.children}
                  </span>
                </td>
                <td data-label={columns[4]}>
                  <strong>{money(item.total, lang)}</strong>
                </td>
                <td data-label={columns[5]}>
                  {localTime(item.createdAt, lang)}
                  <span className="tt-subline">
                    {item.channel === "WEB"
                      ? t("Website", "เว็บไซต์")
                      : t("Admin", "เจ้าหน้าที่")}
                  </span>
                </td>
              </tr>
            ))}
          </AdminTable>
        )}
      </DialogContent>
      {data && (
        <Pages {...data} select={(page) => setQuery({ ...query, page })} />
      )}
    </Dialog>
  );
}

function CustomerList({
  report,
  select,
}: {
  report: CustomerReport;
  select: (page: number) => void;
}) {
  const { t, lang } = useAdmin();
  const [customer, open] = useState<Customer | null>(null);
  const title = t("Customer list", "รายชื่อลูกค้า");
  return (
    <section className={styles.box}>
      <h2>
        {title} · {report.summary.customers}
      </h2>
      <small>
        {t(
          "Contacts come from the latest matching booking for each email. They may be guests and their email addresses may be unverified.",
          "แสดงข้อมูลติดต่อล่าสุดของแต่ละอีเมลจากการจองที่ตรงเงื่อนไข ผู้จองอาจไม่ได้เป็นสมาชิกหรือยืนยันอีเมล",
        )}
      </small>
      {!report.items.length ? (
        <p className={styles.empty} role="status">
          {t("No customers found", "ไม่พบลูกค้า")}
        </p>
      ) : (
        <table className={styles.table} aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{t("Contact", "ข้อมูลติดต่อ")}</th>
              <th scope="col">{t("Bookings", "การจอง")}</th>
              <th scope="col">{t("Last booked", "จองล่าสุด")}</th>
              <th scope="col">{t("Booking value", "มูลค่าการจอง")}</th>
              <th scope="col">{t("History", "ประวัติ")}</th>
            </tr>
          </thead>
          <tbody>
            {report.items.map((item) => (
              <tr key={item.email}>
                <th scope="row">
                  <strong>{item.name || "—"}</strong>
                  <small>{item.email}</small>
                  <small>
                    {[item.phone, item.locale].filter(Boolean).join(" · ")}
                  </small>
                </th>
                <td>
                  {t("Confirmed", "ยืนยันแล้ว")} {item.confirmed}
                  <small>
                    {t("Cancelled", "ยกเลิกแล้ว")} {item.cancelled}
                  </small>
                  <small>
                    {t("Passengers", "ผู้โดยสาร")} {item.passengers}
                  </small>
                </td>
                <td>
                  <span className={styles.mobile}>
                    {t("Last booked", "จองล่าสุด")}
                  </span>
                  {localTime(item.lastBookedAt, lang)}
                  {item.firstBookedAt !== item.lastBookedAt && (
                    <small>
                      {t("First", "ครั้งแรก")} ·{" "}
                      {localTime(item.firstBookedAt, lang)}
                    </small>
                  )}
                </td>
                <td>
                  <span className={styles.mobile}>
                    {t("Booking value", "มูลค่าการจอง")}
                  </span>
                  <b>{money(item.value, lang)}</b>
                </td>
                <td>
                  <IconButton
                    aria-label={
                      t("Booking history for ", "ประวัติการจองของ ") + item.email
                    }
                    title={t("Booking history", "ประวัติการจอง")}
                    color="primary"
                    onClick={() => open(item)}
                  >
                    <History size={20} />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pages
        page={report.page}
        pageSize={report.pageSize}
        total={report.summary.customers}
        select={select}
      />
      {customer && (
        <BookingHistory customer={customer} close={() => open(null)} />
      )}
    </section>
  );
}

export default function Customers() {
  const { t, lang, notify } = useAdmin();
  const [fields, setFields] = useState<Filters>({});
  const [query, setQuery] = useState<Filters & { page: number }>({ page: 1 });
  const { loading, data } = useReport<CustomerReport>("customers", query);
  const invalid = !!fields.from && !!fields.to && fields.from > fields.to;
  const pending = (["from", "to", "search"] as const).some(
    (key) => (fields[key]?.trim() || "") !== (query[key] || ""),
  );
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);
  const disabled = !data || pending || !data.summary.customers || exporting;
  async function download(type: "xlsx" | "pdf" | "csv") {
    if (!data || disabled) return;
    const count = data.summary.customers;
    const log = fileAudit(`customers.${type}`);
    setExporting(true);
    setError("");
    try {
      if (!(await log("started", count))) throw Error("AUDIT");
      let file: Blob;
      if (type === "csv") {
        file = new Blob([customerSummaryCsv(data.summary, query, lang, t)], {
          type: "text/csv;charset=utf-8",
        });
      } else {
        const report = await allCustomers(
          query,
          log.requestId,
          count,
          () => cancelled.current,
        );
        if (cancelled.current) throw Error("CANCELLED");
        file =
          type === "xlsx"
            ? await (
                await import("./customer-excel")
              ).customerExcel(report, query, lang)
            : await (
                await import("./customer-pdf")
              ).customerPdf(report, query, lang);
      }
      if (cancelled.current) throw Error("CANCELLED");
      const link = document.createElement("a");
      const url = URL.createObjectURL(file);
      link.href = url;
      link.download =
        type === "csv"
          ? "timetourbkk-summary.csv"
          : "timetourbkk-customers." + type;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      if (!(await log("completed", count)))
        setError(
          t(
            "Download started but the audit entry could not be completed.",
            "เริ่มดาวน์โหลดแล้ว แต่บันทึกผลกิจกรรมไม่สำเร็จ",
          ),
        );
    } catch (e) {
      await log(cancelled.current ? "cancelled" : "failed", 0);
      if (e instanceof Error && e.message === "LOGIN") notify(e);
      else
        setError(
          t(
            "Could not prepare the export. Refresh the report and try again.",
            "เตรียมไฟล์ไม่สำเร็จ กรุณารีเฟรชรายงานแล้วลองอีกครั้ง",
          ),
        );
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className={styles.dashboard}>
      <form
        className={styles.box}
        method="post"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid && !exporting)
            setQuery({
              page: 1,
              search: fields.search?.trim() || undefined,
              from: fields.from || undefined,
              to: fields.to || undefined,
            });
        }}
      >
        <div className={styles.filters}>
          <TextField
            name="search"
            disabled={exporting}
            type="search"
            size="small"
            label={t("Search customers", "ค้นหาลูกค้า")}
            placeholder={t(
              "Email, name, phone or reference",
              "อีเมล ชื่อ เบอร์โทร หรือรหัสการจอง",
            )}
            value={fields.search ?? ""}
            onChange={(e) => setFields({ ...fields, search: e.target.value })}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { maxLength: 254, spellCheck: false },
            }}
          />
          {(["from", "to"] as const).map((key) => (
            <TextField
              key={key}
              type="date"
              size="small"
              name={key}
              disabled={exporting}
              error={invalid}
              label={
                key === "from"
                  ? t("Booked from", "จองตั้งแต่")
                  : t("Booked to", "จองถึง")
              }
              value={fields[key] ?? ""}
              onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          ))}
        </div>
        {invalid && (
          <Alert severity="warning">
            {t(
              "Choose an end date on or after the start date.",
              "วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น",
            )}
          </Alert>
        )}
        <div className={styles.line}>
          <small aria-live="polite">
            {pending
              ? t(
                  "Apply filters to update the results.",
                  "กดใช้ตัวกรองเพื่อปรับผลลัพธ์",
                )
              : t(
                  "Booking dates in Bangkok time (UTC+7)",
                  "วันที่ทำรายการตามเวลาไทย (UTC+7)",
                )}
          </small>
          <div className="actions">
            <IconButton
              aria-label={t("Refresh", "รีเฟรช")}
              title={t("Refresh", "รีเฟรช")}
              onClick={() => setQuery({ ...query })}
              disabled={loading || exporting}
            >
              <RefreshCw size={18} />
            </IconButton>
            <Button
              disabled={exporting}
              onClick={() => {
                setFields({});
                setQuery({ page: 1 });
              }}
            >
              {t("Reset", "ล้างตัวกรอง")}
            </Button>
            <Button
              variant="contained"
              startIcon={<Search size={17} />}
              type="submit"
              disabled={invalid || exporting}
            >
              {t("Apply filters", "ใช้ตัวกรอง")}
            </Button>
          </div>
        </div>
        <div className={styles.line}>
          <small>
            {t(
              "Excel and PDF include contacts from every matching page.",
              "Excel และ PDF รวมข้อมูลติดต่อของลูกค้าที่ตรงกับตัวกรองทุกหน้า",
            )}
          </small>
          <div className="actions">
            <Button
              disabled={disabled}
              variant="outlined"
              onClick={() => download("xlsx")}
              startIcon={<FileSpreadsheet size={17} />}
            >
              {t("Export Excel", "ส่งออก Excel")}
            </Button>
            <Button
              disabled={disabled}
              variant="outlined"
              onClick={() => download("pdf")}
              startIcon={<FileText size={17} />}
            >
              {t("Export PDF", "ส่งออก PDF")}
            </Button>
            <Button
              disabled={disabled}
              onClick={() => download("csv")}
              startIcon={<Download size={16} />}
            >
              {t("Export summary CSV", "ดาวน์โหลดสรุป CSV")}
            </Button>
          </div>
        </div>
        {exporting && (
          <LinearProgress aria-label={t("Preparing export", "กำลังเตรียมไฟล์")} />
        )}
        {error && (
          <Alert severity="warning" onClose={() => setError("")}>
            {error}
          </Alert>
        )}
      </form>
      {!data ? (
        <RequestStatus loading={loading} retry={() => setQuery({ ...query })} />
      ) : (
        <>
          <Summary s={data.summary} />
          <CustomerList
            report={data}
            select={(page) => setQuery({ ...query, page })}
          />
        </>
      )}
    </div>
  );
}
