"use client";

import { useRef, useState } from "react";
import {
  Alert,
  Button,
  IconButton,
  LinearProgress,
  MenuItem,
  TextField,
} from "@mui/material";
import {
  ChevronLeft,
  ChevronRight,
  Link2,
  RefreshCw,
  Search,
} from "lucide-react";
import { outcomes, type AuditPage, type Outcome } from "../audit";
import { useReport, useAdmin } from "./client";
import { LogMaintenance } from "./LogMaintenance";
import styles from "./AuditLog.module.css";

type Filters = {
  search?: string;
  outcome?: Outcome;
  from?: string;
  to?: string;
};
type Query = Filters & { page: number };
const statuses: Record<Outcome, string[]> = {
  started: ["Started", "เริ่มแล้ว"],
  completed: ["Completed", "สำเร็จ"],
  failed: ["Failed", "ไม่สำเร็จ"],
  cancelled: ["Cancelled", "ยกเลิก"],
};
const actions: Record<string, string[]> = {
  login: ["Sign in", "เข้าสู่ระบบ"],
  logout: ["Sign out", "ออกจากระบบ"],
  logBackup: ["Prepare log backup", "สร้างไฟล์สำรองประวัติ"],
  logClear: ["Clear backed-up logs", "ล้างประวัติที่สำรองแล้ว"],
  customers: ["View customer list", "ดูรายชื่อลูกค้า"],
  customerHistory: ["View booking history", "ดูประวัติการจอง"],
  "customers.xlsx": ["Export customers to Excel", "ส่งออกรายชื่อลูกค้าเป็น Excel"],
  "customers.pdf": ["Export customers to PDF", "ส่งออกรายชื่อลูกค้าเป็น PDF"],
  "customers.csv": ["Export summary to CSV", "ส่งออกสรุปเป็น CSV"],
  "customers.export": ["Prepare customer data", "เตรียมข้อมูลลูกค้า"],
  "master.provinces.import": ["Import provinces", "นำเข้าจังหวัด"],
  "master.pickups.import": ["Import pickup points", "นำเข้าจุดรับ"],
  "master.provinces.template": ["Province template", "แม่แบบจังหวัด"],
  "master.pickups.template": ["Pickup point template", "แม่แบบจุดรับ"],
  draft: ["Save draft", "บันทึกฉบับร่าง"],
  publish: ["Publish settings", "เผยแพร่การตั้งค่า"],
  rollback: ["Restore settings", "คืนค่ารุ่นก่อน"],
  adminBook: ["Create booking", "สร้างการจอง"],
  cancel: ["Cancel booking", "ยกเลิกการจอง"],
  decline: ["Decline change", "ปฏิเสธคำขอเปลี่ยนแปลง"],
  reschedule: ["Reschedule booking", "เลื่อนการจอง"],
  block: ["Block vehicle", "ระงับการใช้รถ"],
  unblock: ["Release vehicle", "เปิดใช้รถ"],
  departure: ["Update departure", "แก้ไขรอบเดินทาง"],
  createAccount: ["Create account", "สร้างบัญชี"],
  updateAccount: ["Edit account", "แก้ไขบัญชี"],
  deleteAccount: ["Delete account", "ลบบัญชี"],
  role: ["Change access", "แก้ไขสิทธิ์"],
  "chat.claim": ["Claim chat", "รับเรื่องแชต"],
  "chat.transfer": ["Transfer chat", "ส่งต่อแชต"],
  "chat.close": ["Close chat", "ปิดแชต"],
  email: ["Update email settings", "ตั้งค่าอีเมล"],
  sign: ["Save QR sign", "บันทึกป้าย QR"],
  announce: ["Publish announcement", "เผยแพร่ข่าว"],
  withdraw: ["Withdraw announcement", "ถอนข่าว"],
};

export default function AuditLog() {
  const { t, lang } = useAdmin();
  const top = useRef<HTMLDivElement>(null);
  const [fields, edit] = useState<Filters>({});
  const [query, request] = useState<Query>({ page: 1 });
  const { loading, data } = useReport<AuditPage>("audit", query);
  const invalid = !!fields.from && !!fields.to && fields.from > fields.to;
  const dates = new Intl.DateTimeFormat(t("en-GB", "th-TH"), {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  function apply(filters: Filters) {
    const clean = {
      search: filters.search?.trim() || undefined,
      outcome: filters.outcome,
      from: filters.from || undefined,
      to: filters.to || undefined,
    };
    edit(clean);
    request({ ...clean, page: 1 });
  }
  function go(next: Query) {
    request(next);
    top.current?.scrollIntoView({ block: "start" });
  }
  const refresh = () => request({ ...query });
  return (
    <div className={styles.log} ref={top}>
      <form
        className="panel"
        method="post"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid) apply(fields);
        }}
      >
        <div className={styles.filters}>
          <TextField
            size="small"
            name="search"
            type="search"
            label={t("Search audit log", "ค้นหาประวัติการใช้งาน")}
            placeholder={t(
              "Actor, action, target, ID or code",
              "ผู้ใช้ การกระทำ เป้าหมาย ID หรือรหัส",
            )}
            value={fields.search ?? ""}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { maxLength: 100, spellCheck: false },
            }}
            onChange={(e) => edit({ ...fields, search: e.target.value })}
          />
          <TextField
            select
            size="small"
            label={t("Status", "สถานะ")}
            value={fields.outcome ?? "all"}
            onChange={(e) =>
              edit({
                ...fields,
                outcome: outcomes.find((key) => key === e.target.value),
              })
            }
          >
            <MenuItem value="all">{t("All statuses", "ทุกสถานะ")}</MenuItem>
            {outcomes.map((key) => (
              <MenuItem key={key} value={key}>
                {statuses[key][lang]}
              </MenuItem>
            ))}
          </TextField>
          {(["from", "to"] as const).map((key) => (
            <TextField
              key={key}
              size="small"
              name={key}
              type="date"
              error={invalid}
              label={key === "from" ? t("From", "ตั้งแต่วันที่") : t("To", "ถึงวันที่")}
              slotProps={{ inputLabel: { shrink: true } }}
              value={fields[key] ?? ""}
              onChange={(e) => edit({ ...fields, [key]: e.target.value })}
            />
          ))}
        </div>
        {invalid && (
          <Alert severity="warning">
            {t("End date cannot precede start date.", "วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น")}
          </Alert>
        )}
        <div className={styles.bar}>
          <small>
            {t(
              "Newest first · Bangkok time (UTC+7)",
              "ใหม่สุดก่อน · เวลาไทย (UTC+7)",
            )}
          </small>
          <div className="actions">
            <IconButton
              aria-label={t("Refresh", "รีเฟรช")}
              onClick={refresh}
              disabled={loading}
            >
              <RefreshCw size={18} />
            </IconButton>
            <Button onClick={() => apply({})}>{t("Reset", "ล้างตัวกรอง")}</Button>
            <Button
              type="submit"
              variant="contained"
              disabled={invalid}
              startIcon={<Search size={17} />}
            >
              {t("Apply filters", "ใช้ตัวกรอง")}
            </Button>
          </div>
        </div>
      </form>
      <section className="panel" aria-busy={loading}>
        <div className={styles.bar}>
          <h2>{t("Activity log", "บันทึกกิจกรรม")}</h2>
          <LogMaintenance
            kind="audit"
            onCleared={() => request({ ...query, page: 1 })}
          />
        </div>
        <small>
          {t(
            "Select a request ID to see related events across all dates and statuses. Browser events report actions in the app and cannot verify that a file was saved.",
            "เลือกรหัสคำขอเพื่อดูเหตุการณ์ที่เกี่ยวข้องทุกวันและทุกสถานะ รายการจากเบราว์เซอร์แสดงการทำงานในแอป แต่ยืนยันการบันทึกไฟล์ลงเครื่องไม่ได้",
          )}
        </small>
        {loading ? (
          <LinearProgress aria-label={t("Loading", "กำลังโหลด")} />
        ) : !data ? (
          <Alert
            severity="error"
            action={<Button onClick={refresh}>{t("Retry", "ลองอีกครั้ง")}</Button>}
          >
            {t("Could not load activity.", "โหลดประวัติไม่สำเร็จ")}
          </Alert>
        ) : (
          <>
            {data.items.length === 0 ? (
              <p role="status" className={styles.empty}>
                {t("No matching events", "ไม่พบกิจกรรมที่ตรงกับตัวกรอง")}
              </p>
            ) : (
              <table
                className={styles.table}
                aria-label={t("Activity log", "บันทึกกิจกรรม")}
              >
                <thead>
                  <tr>
                    <th scope="col">
                      {t("Time / Event ID", "เวลา / รหัสเหตุการณ์")}
                    </th>
                    <th scope="col">{t("Actor / Source", "ผู้ใช้ / ที่มา")}</th>
                    <th scope="col">{t("Action", "การกระทำ")}</th>
                    <th scope="col">{t("Details", "รายละเอียด")}</th>
                    <th scope="col">{t("Status", "สถานะ")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => {
                    const status = row.outcome ?? "completed";
                    const action =
                      Object.hasOwn(actions, row.action) &&
                      actions[row.action][lang];
                    const id = row.requestId;
                    return (
                      <tr key={row._id}>
                        <td>
                          <time dateTime={row.createdAt} title={row.createdAt}>
                            {dates.format(new Date(row.createdAt))}
                          </time>
                          <small>ID · {row._id}</small>
                        </td>
                        <td>
                          <b>{row.actor}</b>
                          <small>
                            {row.source === "browser"
                              ? t("Browser", "เบราว์เซอร์")
                              : t("Server", "เซิร์ฟเวอร์")}
                          </small>
                        </td>
                        <th scope="row">
                          {action || row.action}
                          {action && <small>{row.action}</small>}
                        </th>
                        <td>
                          {row.count !== undefined && (
                            <div>
                              {t("Rows", "จำนวนแถว")} · {row.count}
                            </div>
                          )}
                          {row.target && (
                            <div>
                              {t("Target", "เป้าหมาย")} · {row.target}
                            </div>
                          )}
                          {id && (
                            <button
                              type="button"
                              className={styles.request}
                              aria-label={t("Show request ", "ดูคำขอ ") + id}
                              onClick={() => {
                                edit({ search: id });
                                go({ page: 1, search: id });
                              }}
                            >
                              <Link2 size={15} />
                              <span>{id}</span>
                            </button>
                          )}
                          {!row.target && row.count === undefined && !id && "—"}
                        </td>
                        <td>
                          <span className={styles.badge} data-status={status}>
                            {statuses[status][lang]}
                          </span>
                          {row.code && <small>{row.code}</small>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {(data.page > 1 || data.more) && (
              <div className={styles.pages}>
                <IconButton
                  disabled={data.page === 1}
                  aria-label={t("Previous page", "หน้าก่อนหน้า")}
                  onClick={() => go({ ...query, page: data.page - 1 })}
                >
                  <ChevronLeft />
                </IconButton>
                <span aria-live="polite">
                  {t("Page ", "หน้า ")}
                  {data.page}
                </span>
                <IconButton
                  disabled={!data.more}
                  aria-label={t("Next page", "หน้าถัดไป")}
                  onClick={() => go({ ...query, page: data.page + 1 })}
                >
                  <ChevronRight />
                </IconButton>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
