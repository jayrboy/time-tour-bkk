"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { Download, Link2, QrCode, X } from "lucide-react";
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
  const [image, setImage] = useState<{ png: string; svg: string } | null>();
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const [png, svg] = await Promise.all([
          QRCode.toDataURL(url, { width: 1024 }),
          QRCode.toString(url, { type: "svg" }),
        ]);
        setImage({
          png,
          svg: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
        });
      } catch {
        setImage(null);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [url]);

  if (image === null)
    return (
      <Alert severity="error">
        {t(
          "Could not create a QR code. Try a shorter URL.",
          "สร้าง QR Code ไม่สำเร็จ ลองใช้ URL ที่สั้นลง",
        )}
      </Alert>
    );
  if (!image)
    return (
      <LinearProgress
        aria-label={t("Generating QR code", "กำลังสร้าง QR Code")}
      />
    );
  return (
    <div className="qr-result">
      <Image
        src={image.png}
        alt={t("QR code for ", "QR Code สำหรับ ") + host}
        unoptimized
        width={224}
        height={224}
      />
      <div className="qr-files">
        <strong>{host}</strong>
        <Button
          variant="contained"
          startIcon={<Download size={18} />}
          href={image.png}
          download="timetourbkk-qr.png"
        >
          {t("Download PNG", "ดาวน์โหลด PNG")}
        </Button>
        <Button
          variant="outlined"
          startIcon={<Download size={18} />}
          href={image.svg}
          download="timetourbkk-qr.svg"
        >
          {t("Download SVG", "ดาวน์โหลด SVG")}
        </Button>
      </div>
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
                "Paste a link to generate your QR code automatically.",
                "วางลิงก์เพื่อสร้าง QR Code อัตโนมัติ",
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
      <div aria-live="polite">
        {address && url.length <= maxQrCharacters ? (
          <QrPreview key={url} url={url} host={address.host} />
        ) : address ? (
          <Alert severity="error">
            {t(
              "URL too long. Try a shorter link.",
              "URL ยาวเกินไป ลองใช้ลิงก์ที่สั้นลง",
            )}
          </Alert>
        ) : (
          <div className="qr-placeholder">
            <QrCode size={40} strokeWidth={1.5} aria-hidden="true" />
            {t(
              "QR preview and PNG / SVG downloads",
              "ตัวอย่าง QR Code และไฟล์ดาวน์โหลด PNG / SVG",
            )}
          </div>
        )}
      </div>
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
  const [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  return (
    <>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const value = {
            headline: f.getAll("headline"),
            body: f.getAll("body"),
            pinned: f.has("pin"),
            roles: f.getAll("role"),
            startsAt: start || new Date().toISOString(),
            expiresAt: end,
          };
          if (await save("announce", { value })) {
            form.reset();
            setStart("");
            setEnd("");
          }
        }}
      >
        {["EN", "TH"].map((l) => (
          <div key={l} className="row">
            <TextField
              required
              name="headline"
              label={t("Headline", "หัวข้อ") + " " + l}
            />
            <TextField
              required
              name="body"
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
              control={<Checkbox name="role" value={r} />}
            />
          ))}
        </div>
        <div className="row">
          <TimeField
            label={t("Publish from", "เริ่มเผยแพร่")}
            value={start}
            change={setStart}
          />
          <TimeField
            label={t("Expires", "หมดอายุ")}
            value={end}
            change={setEnd}
          />
        </div>
        <FormControlLabel
          label={t("Pin announcement", "ปักหมุดข่าว")}
          control={<Checkbox name="pin" />}
        />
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
