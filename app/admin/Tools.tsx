"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { Download, Eye, Link2, QrCode, X } from "lucide-react";
import { createPoster, poster } from "./qrPoster";
import {
  Button,
  IconButton,
  InputAdornment,
  LinearProgress,
  TextField,
  MenuItem,
  FormControlLabel,
  Checkbox,
  Alert,
} from "@mui/material";
import {
  asBangkokInput,
  fromBangkokInput,
  localTime,
  roles,
  type Account,
} from "../platform";
import { useAdmin, useResource, useSave, api } from "./client";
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
  const [value, setValue] = useState("");
  const url = value.trim();
  const address = webAddress(url);
  const invalid = !!url && !address;
  return (
    <div className="panel">
      <TextField
        type="url"
        label={t("Destination URL", "URL ปลายทาง")}
        placeholder="https://time-tour-bkk.vercel.app/"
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
                "Paste a link to preview the printable QR guide.",
                "วางลิงก์เพื่อดูตัวอย่างป้าย QR พร้อมวิธีใช้งาน",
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
  expiresAt: string;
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
  return (
    <>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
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
        <Button variant="contained" type="submit" disabled={busy}>
          {t("Publish announcement", "เผยแพร่ข่าว")}
        </Button>
      </form>
      {data?.items.map((n) => (
        <div className="panel" key={n._id}>
          <small>
            {localTime(n.startsAt, lang)} · {n.roles.join(", ")}
          </small>
          <b>{n.headline[lang]}</b>
          {n.body[lang]}
          {n.enabled ? (
            <Button
              disabled={busy}
              onClick={() => save("withdraw", { id: n._id })}
            >
              {t("Withdraw", "ยกเลิกข่าว")}
            </Button>
          ) : (
            t("Withdrawn", "ยกเลิกแล้ว")
          )}
        </div>
      ))}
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
  const { data } = useResource<{
    list: Delivery[];
    pending: { ref: string; at: string }[];
  }>("deliveries", "admin", 20000);
  return (
    <>
      <div className="panel">
        <h3>
          {t("Pending reminders", "งานเตือนที่รอส่ง")} · {data?.pending.length}
        </h3>
        {data?.pending.map((p) => (
          <p key={p.ref}>
            {p.ref} · {localTime(p.at, lang)} UTC+7
          </p>
        ))}
      </div>
      <p>mock-email · SIMULATE</p>
      {data?.list.map((d) => (
        <details key={d._id} className="panel">
          <summary>
            {d.status} · {d.ref} · {d.event}
          </summary>
          <small>
            {localTime(d.at, lang)} · {d.locale} · v{d.version} · {d.masked} ·{" "}
            {t("Attempts", "จำนวนครั้ง")} {d.attempts}
          </small>
          <h3>{d.heading}</h3>
          <div className="preview">{d.body}</div>
        </details>
      ))}
    </>
  );
}
export function Access() {
  const { t, session } = useAdmin();
  const { data, refresh } = useResource<{
    items: (Account & { disabled?: boolean })[];
  }>("accounts");
  const { save, busy } = useSave(refresh);
  return (
    <>
      {data?.items.map((a) => (
        <form
          key={a.id + a.role + !!a.disabled}
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save("role", {
              id: a.id,
              role: f.get("role"),
              enabled: f.has("enabled"),
            });
          }}
        >
          <b>{a.id}</b>
          <div className="row">
            <TextField
              name="role"
              select
              disabled={a.id === "admin"}
              defaultValue={a.role}
              label={t("Role", "บทบาท") + " · " + session.environment}
            >
              {roles.map((r) => (
                <MenuItem key={r} value={r}>
                  {r}
                </MenuItem>
              ))}
            </TextField>
            <FormControlLabel
              label={t("Enabled", "เปิดใช้")}
              control={
                <Checkbox
                  disabled={a.id === "admin"}
                  name="enabled"
                  defaultChecked={!a.disabled}
                />
              }
            />
            {a.id !== "admin" && (
              <Button disabled={busy} type="submit">
                {t("Apply and sign out account", "บันทึกและออกจากระบบบัญชีนี้")}
              </Button>
            )}
          </div>
        </form>
      ))}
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
  return (
    <>
      <div className="panel">
        <TextField
          label={t("Search revisions", "ค้นหารุ่น")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {session.canEdit.length > 0 && (
          <TextField
            label={t("Rollback reason", "เหตุผลที่ย้อนรุ่น")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </div>
      {data?.rows
        .filter((r) =>
          JSON.stringify(r).toLowerCase().includes(query.toLowerCase()),
        )
        .map((r) => (
          <div key={r._id} className="panel">
            <h3>
              v{r._id} · {r.actor}
            </h3>
            <small>
              {r._id > 1 && localTime(r.createdAt, lang)} ·{" "}
              {r.changes.join(", ")}
            </small>
            <p>{r.reason}</p>
            {session.canEdit.length > 0 && r._id !== data.rows[0]._id && (
              <Button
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
            )}
          </div>
        ))}
      {data?.logs.map((l, i) => (
        <p key={i}>
          {localTime(l.createdAt, lang)} · {l.actor} · {l.action} · {l.target}
        </p>
      ))}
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
