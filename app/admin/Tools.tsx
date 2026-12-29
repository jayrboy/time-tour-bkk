"use client";
import { Fragment, useEffect, useState } from "react";
import Image from "next/image";
import { Download, Eye, Link2, QrCode, X } from "lucide-react";
import { createPoster, poster } from "./qrPoster";
import {
  Button,
  IconButton,
  InputAdornment,
  LinearProgress,
  TextField,
  FormControl,
  FormLabel,
  FormControlLabel,
  Pagination,
  Checkbox,
  Alert,
} from "@mui/material";
import {
  asBangkokInput,
  fromBangkokInput,
  localTime,
  roles,
} from "../platform";
import { useAdmin, useResource, useSave, api } from "./client";
import { LogMaintenance } from "./LogMaintenance";
import { AdminTable } from "./AdminTable";
import { communicationLabels } from "./communication-labels";
import QRCode from "qrcode";

function TimeField({
  value,
  change,
  label,
}: {
  value: string;
  change: (s: string) => void;
  label: string;
}) {
  return (
    <TextField
      type="datetime-local"
      label={label + " · UTC+7"}
      slotProps={{ inputLabel: { shrink: true } }}
      value={asBangkokInput(value)}
      onChange={(e) => change(fromBangkokInput(e.target.value))}
    />
  );
}

// Version 40 at the encoder's default M level holds at most 5,596 digits.
// Skip oversized pastes before segmentation. The encoder checks exact capacity.
const maxQrCharacters = 5596;

function webAddress(value: string) {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return null;
  try {
    const address = new URL(value);
    return address.username || address.password ? null : address;
  } catch {
    return null;
  }
}

function QrPreview({ url, host }: { url: string; host: string }) {
  const { t } = useAdmin();
  const [result, setResult] = useState<
    { png: string; pdf: string } | "large" | "failed"
  >();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!url || url.length > maxQrCharacters) return;
    let active = true;
    let file: string | undefined;
    const timer = setTimeout(async () => {
      let png: string;
      try {
        png = await QRCode.toDataURL(url, { width: 1024 });
      } catch {
        if (active) setResult("large");
        return;
      }
      try {
        const blob = await createPoster(url, png);
        if (!active) return;
        file = URL.createObjectURL(blob);
        setResult({ png, pdf: file });
      } catch {
        if (active) setResult("failed");
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
      if (file) URL.revokeObjectURL(file);
    };
  }, [url, attempt]);

  const ready = typeof result === "object" ? result : undefined;
  const { qr } = poster;
  return (
    <div className="qr-layout">
      <div className="qr-files" aria-live="polite">
        <h3>{t("Passenger guide", "คู่มือผู้โดยสาร")}</h3>
        <small>
          {t("A4 · 1 page · Thai and English", "A4 · 1 หน้า · ไทยและอังกฤษ")}
        </small>
        <p>
          {t(
            "Three illustrated steps to choose a tour, check the price and confirm a private car booking.",
            "ภาพประกอบ 3 ขั้นตอน ตั้งแต่เลือกทัวร์ เช็กราคา จนถึงยืนยันการจองรถเหมา",
          )}
        </p>
        {url.length > maxQrCharacters || result === "large" ? (
          <Alert severity="error">
            {t(
              "URL too long. Try a shorter link.",
              "URL ยาวเกินไป ลองใช้ลิงก์ที่สั้นลง",
            )}
          </Alert>
        ) : result === "failed" ? (
          <Alert
            severity="error"
            action={
              <Button
                onClick={() => {
                  setResult(undefined);
                  retry(attempt + 1);
                }}
              >
                {t("Retry", "ลองอีกครั้ง")}
              </Button>
            }
          >
            {t("Could not prepare the PDF.", "เตรียมไฟล์ PDF ไม่สำเร็จ")}
          </Alert>
        ) : ready ? (
          <>
            <strong>{host}</strong>
            <Button
              variant="contained"
              startIcon={<Download size={18} />}
              href={ready.pdf}
              download="TimeTourBKK-guide.pdf"
            >
              {t("Download PDF", "ดาวน์โหลด PDF")}
            </Button>
            <Button
              variant="outlined"
              startIcon={<Eye size={18} />}
              href={ready.pdf}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("Open full-size PDF", "ดู PDF ขนาดจริง")}
            </Button>
            <small>
              {t(
                "Test the QR code before printing.",
                "ลองสแกนเพื่อตรวจสอบลิงก์ก่อนพิมพ์",
              )}
            </small>
          </>
        ) : url ? (
          <LinearProgress aria-label={t("Preparing PDF", "กำลังสร้าง PDF")} />
        ) : (
          <Button
            variant="contained"
            disabled
            startIcon={<Download size={18} />}
          >
            {t("Download PDF", "ดาวน์โหลด PDF")}
          </Button>
        )}
      </div>
      <figure
        className="qr-paper"
        aria-label={t("Print preview", "ตัวอย่างก่อนพิมพ์")}
      >
        <Image
          src="/print/day-trips.jpg"
          alt=""
          width={1132}
          height={1600}
          unoptimized
        />
        <div
          className="qr-slot"
          style={{
            top: (qr.top / poster.height) * 100 + "%",
            left: (qr.left / poster.width) * 100 + "%",
            width: (qr.size / poster.width) * 100 + "%",
          }}
        >
          {ready ? (
            <Image
              src={ready.png}
              alt={t("QR code for ", "QR Code สำหรับ ") + host}
              unoptimized
              width={1024}
              height={1024}
            />
          ) : (
            <QrCode size="45%" strokeWidth={1.4} aria-hidden="true" />
          )}
        </div>
        {ready && host.length <= 32 && (
          <span
            style={{
              left: (poster.host.left / poster.width) * 100 + "%",
              top:
                ((poster.host.baseline - poster.host.font) / poster.height) *
                  100 +
                "%",
              fontSize: (poster.host.font / poster.width) * 100 + "cqw",
            }}
          >
            {host}
          </span>
        )}
      </figure>
    </div>
  );
}

export function QrGenerator() {
  const { t } = useAdmin();
  const [value, setValue] = useState("https://time-tour-bkk.vercel.app/");
  const url = value.trim();
  const address = webAddress(url);
  const invalid = !!url && !address;
  return (
    <div className="panel">
      <TextField
        type="url"
        required
        label={t("Destination URL", "URL ปลายทาง")}
        placeholder="https://…"
        autoComplete="off"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        error={invalid}
        helperText={
          invalid
            ? t(
                "Enter a valid http:// or https:// URL without login details.",
                "กรอก URL ที่ขึ้นต้นด้วย http:// หรือ https:// โดยไม่ใส่ชื่อผู้ใช้หรือรหัสผ่านในลิงก์",
              )
            : t(
                "Change the URL to update the QR code and PDF automatically.",
                "เมื่อเปลี่ยน URL ระบบจะสร้าง QR Code และ PDF ใหม่ให้อัตโนมัติ",
              )
        }
        slotProps={{
          htmlInput: { autoCapitalize: "none", spellCheck: false },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Link2 size={20} />
              </InputAdornment>
            ),
            endAdornment: value && (
              <InputAdornment position="end">
                <IconButton
                  edge="end"
                  aria-label={t("Clear URL", "ล้าง URL")}
                  onClick={() => setValue("")}
                >
                  <X size={18} />
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />
      <QrPreview
        key={url}
        url={address ? url : ""}
        host={address?.host ?? ""}
      />
    </div>
  );
}

type Bulletin = {
  _id: string;
  headline: string[];
  body: string[];
  pinned: boolean;
  enabled: boolean;
  startsAt: string;
  expiresAt: string | null;
  roles: string[];
};
export function News() {
  const { lang, t } = useAdmin();
  const { data, refresh } = useResource<{ items: Bulletin[] }>("news");
  const { busy, save } = useSave(refresh);
  const empty = {
    headline: ["", ""],
    body: ["", ""],
    pinned: false,
    roles: [] as string[],
    startsAt: "",
    expiresAt: "",
  };
  const [draft, setDraft] = useState(empty);
  const update = (patch: Partial<typeof draft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const edit = (field: "headline" | "body", index: number, text: string) =>
    update({
      [field]: draft[field].map((value, i) => (i === index ? text : value)),
    });
  const languages = ["EN", "TH"];
  const title = t("Announcement history", "รายการข่าวภายใน");
  const columns = [
    t("Headline", "หัวข้อ"),
    t("Recipients", "ผู้รับ"),
    t("Publish from", "เริ่มเผยแพร่"),
    t("Expires", "หมดอายุ"),
    t("Actions", "จัดการ"),
  ];
  return (
    <>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!draft.roles.length) return;
          const value = {
            ...draft,
            startsAt: draft.startsAt || new Date().toISOString(),
          };
          if (await save("announce", { value }))
            setDraft((current) => (current === draft ? empty : current));
        }}
      >
        {languages.map((l, i) => (
          <div key={l} className="row">
            <TextField
              required
              name="headline"
              value={draft.headline[i]}
              onChange={(e) => edit("headline", i, e.target.value)}
              label={t("Headline", "หัวข้อ") + " " + l}
            />
            <TextField
              required
              name="body"
              value={draft.body[i]}
              onChange={(e) => edit("body", i, e.target.value)}
              label={t("Message", "ข้อความ") + " " + l}
              multiline
            />
          </div>
        ))}
        <FormControl component="fieldset">
          <FormLabel component="legend" required>
            {t(
              "Recipients (choose at least one role)",
              "ผู้รับ (เลือกอย่างน้อยหนึ่งกลุ่ม)",
            )}
          </FormLabel>
          <div className="row">
            {roles.map((r) => (
              <FormControlLabel
                key={r}
                label={r}
                control={
                  <Checkbox
                    name="role"
                    value={r}
                    checked={draft.roles.includes(r)}
                    onChange={(_, checked) =>
                      update({
                        roles: roles.filter((role) =>
                          role === r ? checked : draft.roles.includes(role),
                        ),
                      })
                    }
                  />
                }
              />
            ))}
          </div>
        </FormControl>
        <div className="row">
          <TimeField
            label={t("Publish from", "เริ่มเผยแพร่")}
            value={draft.startsAt}
            change={(startsAt) => update({ startsAt })}
          />
          <TimeField
            label={t("Expires", "หมดอายุ")}
            value={draft.expiresAt}
            change={(expiresAt) => update({ expiresAt })}
          />
        </div>
        <FormControlLabel
          label={t("Pin announcement", "ปักหมุดข่าว")}
          control={
            <Checkbox
              name="pin"
              checked={draft.pinned}
              onChange={(_, pinned) => update({ pinned })}
            />
          }
        />
        <section aria-labelledby="news-preview">
          <h3 id="news-preview">{t("Announcement preview", "ตัวอย่างข่าว")}</h3>
          <p>
            {draft.pinned && t("◆ Pinned · ", "◆ ปักหมุด · ")}
            {t("Recipients", "ผู้รับ")} ·{" "}
            {draft.roles.join(", ") ||
              t("Select at least one role", "เลือกผู้รับอย่างน้อยหนึ่งกลุ่ม")}
          </p>
          <small>
            {draft.startsAt
              ? localTime(draft.startsAt, lang)
              : t("Publish immediately", "เผยแพร่ทันที")}
            {" – "}
            {draft.expiresAt
              ? localTime(draft.expiresAt, lang)
              : t("No expiry", "ไม่กำหนดวันหมดอายุ")}
            {" · UTC+7"}
          </small>
          <div className="row" style={{ marginTop: 12, alignItems: "stretch" }}>
            {languages.map((l, i) => (
              <article
                key={l}
                lang={l.toLowerCase()}
                className="preview"
                style={{ flex: "1 1 240px", minWidth: 0 }}
              >
                <small>{l}</small>
                <div>
                  <strong>
                    {draft.headline[i].trim() || (i ? "หัวข้อข่าว" : "Headline")}
                  </strong>
                </div>
                <p>{draft.body[i].trim() || (i ? "ข้อความข่าว" : "Message")}</p>
              </article>
            ))}
          </div>
        </section>
        <Button
          variant="contained"
          type="submit"
          disabled={busy || !draft.roles.length}
        >
          {t("Publish announcement", "เผยแพร่ข่าว")}
        </Button>
      </form>
      {data && (
        <section className="panel">
          <h3>
            {title} · {data.items.length}
          </h3>
          <AdminTable
            title={title}
            columns={columns}
            empty={
              data.items.length
                ? undefined
                : t("No announcements", "ยังไม่มีข่าวภายใน")
            }
          >
            {data.items.map((n) => (
              <tr key={n._id}>
                <th scope="row" data-label={columns[0]}>
                  <details>
                    <summary>
                      {n.pinned && "◆ "}
                      {n.headline[lang]}
                    </summary>
                    <div className="preview" style={{ fontWeight: 400 }}>
                      {n.body[lang]}
                    </div>
                  </details>
                </th>
                <td data-label={columns[1]}>{n.roles.join(", ")}</td>
                <td data-label={columns[2]}>{localTime(n.startsAt, lang)}</td>
                <td data-label={columns[3]}>
                  {n.expiresAt
                    ? localTime(n.expiresAt, lang)
                    : t("No expiry", "ไม่กำหนด")}
                </td>
                <td data-label={columns[4]}>
                  {n.enabled ? (
                    <Button
                      size="small"
                      disabled={busy}
                      onClick={() => save("withdraw", { id: n._id })}
                    >
                      {t("Withdraw", "ยกเลิกข่าว")}
                    </Button>
                  ) : (
                    t("Withdrawn", "ยกเลิกแล้ว")
                  )}
                </td>
              </tr>
            ))}
          </AdminTable>
        </section>
      )}
    </>
  );
}
type Delivery = {
  _id: string;
  ref: string;
  event: string;
  locale: string;
  version: number;
  masked: string;
  heading: string;
  body: string;
  status: string;
  at: string;
  attempts: number;
};
export function Deliveries() {
  const { lang, t } = useAdmin();
  const { data, refresh } = useResource<{
    list: Delivery[];
    pending: { ref: string; at: string }[];
    emailStatus: string;
  }>("deliveries", "admin", 20000);
  const [open, setOpen] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const title = t("Email delivery", "การส่งอีเมล");
  const pending = t("Pending reminders", "งานเตือนที่รอส่ง");
  const ref = t("Booking", "เลขจอง");
  const columns = [
    ref,
    t("Event time (UTC+7)", "เวลาในระบบ (UTC+7)"),
    t("Event", "เหตุการณ์"),
    t("Status", "สถานะ"),
    t("Attempts", "จำนวนครั้ง"),
    t("Details", "รายละเอียด"),
  ];
  const scheduled = [ref, t("Scheduled for (UTC+7)", "กำหนดส่ง (UTC+7)")];
  const term = search.trim().toLowerCase();
  const labels = communicationLabels(t);
  const rows =
    data?.list.filter((row) =>
      [
        row.ref,
        row.status,
        row.event,
        row.heading,
        labels[row.status],
        labels[row.event],
      ].some((value) => value?.toLowerCase().includes(term)),
    ) ?? [];
  const size = 15;
  const pages = Math.ceil(rows.length / size);
  const selected = Math.min(page, pages || 1);
  return (
    <>
      <section className="panel">
        <div className="table-heading">
          <h3>
            {title} · {data?.emailStatus ?? "…"}
          </h3>
          <LogMaintenance
            kind="email"
            onCleared={() => {
              setOpen("");
              setPage(1);
              void refresh();
            }}
          />
        </div>
        <TextField
          size="small"
          type="search"
          label={t("Search the latest 150 emails", "ค้นหาในอีเมลล่าสุด 150 รายการ")}
          placeholder={t(
            "Booking, subject, event or status",
            "เลขจอง หัวข้อ เหตุการณ์ หรือสถานะ",
          )}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
            setOpen("");
          }}
        />
        {data && (
          <AdminTable
            title={title}
            columns={columns}
            empty={
              rows.length ? undefined : t("No matching emails", "ไม่พบประวัติอีเมล")
            }
          >
            {rows.slice((selected - 1) * size, selected * size).map((d, i) => {
              const expanded = open === d._id;
              const tone = ["ACCEPTED", "SIMULATED"].includes(d.status)
                ? "success"
                : ["FAILED", "TIMEOUT", "BOUNCE", "QUOTA", "BLOCKED"].includes(
                      d.status,
                    )
                  ? "warning"
                  : "neutral";
              return (
                <Fragment key={d._id}>
                  <tr>
                    <th scope="row" data-label={columns[0]}>
                      {d.ref}
                      <small className="tt-subline">{d.masked}</small>
                    </th>
                    <td data-label={columns[1]}>{localTime(d.at, lang)}</td>
                    <td data-label={columns[2]}>
                      {labels[d.event] ?? d.event}
                      <small className="tt-subline">
                        {d.locale} · v{d.version}
                      </small>
                    </td>
                    <td data-label={columns[3]}>
                      <span className="tt-status" data-tone={tone}>
                        {labels[d.status] ?? d.status}
                      </span>
                    </td>
                    <td data-label={columns[4]}>{d.attempts}</td>
                    <td data-label={columns[5]}>
                      <Button
                        size="small"
                        aria-expanded={expanded}
                        aria-controls={
                          expanded ? "mail-detail-" + i : undefined
                        }
                        onClick={() => setOpen(expanded ? "" : d._id)}
                      >
                        {expanded
                          ? t("Hide message", "ซ่อนข้อความ")
                          : t("View message", "ดูข้อความ")}
                      </Button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="tt-detail" id={"mail-detail-" + i}>
                      <td colSpan={columns.length}>
                        <small className="tt-subline">
                          {d.event} · {d.status}
                        </small>
                        <b>{d.heading}</b>
                        <div className="preview">{d.body}</div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </AdminTable>
        )}
        {pages > 1 && (
          <Pagination
            size="small"
            siblingCount={0}
            page={selected}
            count={pages}
            onChange={(_, p) => {
              setPage(p);
              setOpen("");
            }}
          />
        )}
      </section>
      {data && (
        <section className="panel">
          <h3>
            {pending} · {data.pending.length}
          </h3>
          <AdminTable
            title={pending}
            columns={scheduled}
            empty={
              data.pending.length
                ? undefined
                : t("No pending reminders", "ไม่มีงานเตือนที่รอส่ง")
            }
          >
            {data.pending.map((p) => (
              <tr key={p.ref}>
                <th scope="row" data-label={scheduled[0]}>
                  {p.ref}
                </th>
                <td data-label={scheduled[1]}>{localTime(p.at, lang)}</td>
              </tr>
            ))}
          </AdminTable>
        </section>
      )}
    </>
  );
}
type Revision = {
  _id: number;
  reason: string;
  actor: string;
  createdAt: string;
  changes: string[];
};
export function History() {
  const { session, lang, t } = useAdmin();
  const { data, refresh } = useResource<{
    rows: Revision[];
    logs: {
      actor: string;
      action: string;
      target: string;
      createdAt: string;
    }[];
  }>("history");
  const { busy, save } = useSave(refresh);
  const [reason, setReason] = useState(""),
    [query, setQuery] = useState("");
  const editable = session.canEdit.length > 0;
  const title = t("Revision history", "ประวัติการแก้ไข");
  const related = t("Related activity", "ประวัติการดำเนินการที่เกี่ยวข้อง");
  const time = t("Date and time (UTC+7)", "วันเวลา (UTC+7)");
  const actor = t("Edited by", "ผู้แก้ไข");
  const columns = [
    t("Version", "รุ่น"),
    time,
    actor,
    t("Changes", "รายการที่แก้ไข"),
    t("Reason", "เหตุผล"),
  ];
  if (editable) columns.push(t("Actions", "จัดการ"));
  const events = [
    time,
    actor,
    t("Action", "การดำเนินการ"),
    t("Target", "เป้าหมาย"),
  ];
  const rows = data?.rows.filter((r) =>
    JSON.stringify(r).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <section className="panel">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <TextField
            label={t("Search revisions", "ค้นหารุ่น")}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {editable && (
            <TextField
              label={t("Rollback reason", "เหตุผลที่ย้อนรุ่น")}
              required
              helperText={t(
                "At least 2 characters to restore settings",
                "กรอกอย่างน้อย 2 ตัวอักษรเพื่อย้อนรุ่น",
              )}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </div>
        {data && rows && (
          <AdminTable
            title={title}
            columns={columns}
            empty={
              rows.length
                ? undefined
                : t("No matching revisions", "ไม่พบรุ่นที่ตรงกับคำค้น")
            }
          >
            {rows.map((r) => (
              <tr key={r._id}>
                <th scope="row" data-label={columns[0]}>
                  v{r._id}
                  {r._id === data.rows[0]._id && (
                    <div>
                      <span className="tt-status">{t("Current", "ใช้อยู่")}</span>
                    </div>
                  )}
                </th>
                <td data-label={columns[1]}>
                  {r._id > 1 ? localTime(r.createdAt, lang) : "—"}
                </td>
                <td data-label={columns[2]}>{r.actor}</td>
                <td data-label={columns[3]}>{r.changes.join(", ") || "—"}</td>
                <td data-label={columns[4]}>{r.reason}</td>
                {editable && (
                  <td data-label={columns[5]}>
                    {r._id !== data.rows[0]._id ? (
                      <Button
                        size="small"
                        disabled={busy || reason.trim().length < 2}
                        onClick={() => {
                          if (
                            window.confirm(
                              t(
                                `Restore the settings you can edit as a new revision in ${session.environment}?`,
                                `คืนค่าเฉพาะที่มีสิทธิ์เป็นรุ่นใหม่ใน ${session.environment} หรือไม่`,
                              ),
                            )
                          )
                            save("rollback", {
                              environment: session.environment,
                              source: r._id,
                              version: data.rows[0]._id,
                              reason,
                            });
                        }}
                      >
                        {t("Restore as new revision", "ย้อนเป็นรุ่นใหม่")}
                      </Button>
                    ) : (
                      "—"
                    )}
                  </td>
                )}
              </tr>
            ))}
          </AdminTable>
        )}
      </section>
      {!!data?.logs.length && (
        <section className="panel">
          <h3>{related}</h3>
          <AdminTable title={related} columns={events}>
            {data.logs.map((l, i) => (
              <tr key={i}>
                <th scope="row" data-label={events[0]}>
                  {localTime(l.createdAt, lang)}
                </th>
                <td data-label={events[1]}>{l.actor}</td>
                <td data-label={events[2]}>{l.action}</td>
                <td data-label={events[3]}>{l.target || "—"}</td>
              </tr>
            ))}
          </AdminTable>
        </section>
      )}
    </>
  );
}
export function Integrations() {
  const { notify, t, session } = useAdmin();
  const [status, setStatus] = useState<{
    latency: number;
    email: string;
    ai: string;
  }>();
  return (
    <div className="panel">
      <Button
        variant="contained"
        onClick={() =>
          api<NonNullable<typeof status>>("ping").then(setStatus).catch(notify)
        }
      >
        {t(
          `Check ${session.environment} connection`,
          `ตรวจการเชื่อมต่อ ${session.environment}`,
        )}
      </Button>
      {status && (
        <Alert severity="success">
          MongoDB · {status.latency} ms
          <br />
          Email · {status.email}
          <br />
          AI · {status.ai}
        </Alert>
      )}
    </div>
  );
}
