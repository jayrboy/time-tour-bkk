"use client";
import { useEffect, useState } from "react";
import {
  Button,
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
  type Sign,
  type Account,
} from "../platform";
import { useAdmin, useResource, useSave, api } from "./client";
import QRCode from "qrcode";
import { trips } from "../trips";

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
const blank: Sign = {
  code: "",
  label: ["", ""],
  location: "",
  enabled: true,
  trip: 0,
  destination: "TOURS",
  startsAt: "",
  expiresAt: "",
};
function Code({ code }: { code: string }) {
  const { t } = useAdmin();
  const [image, setImage] = useState({ url: "", png: "", svg: "" });
  useEffect(() => {
    let active = true;
    const url = location.origin + "/q/" + code;
    Promise.all([
      QRCode.toDataURL(url, { width: 640 }),
      QRCode.toString(url, { type: "svg" }),
    ]).then(([png, svg]) => {
      if (active)
        setImage({
          url,
          png,
          svg: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
        });
    });
    return () => {
      active = false;
    };
  }, [code]);
  if (!image.url) return null;
  return (
    <div className="row">
      <div
        style={{
          width: 156,
          height: 156,
          background: "url(" + image.png + ") center / contain",
        }}
        role="img"
        aria-label={"QR " + code}
      />
      <div>
        <p>
          <a href={image.url} target="_blank" rel="noreferrer">
            {image.url}
          </a>
        </p>
        <div className="row">
          <Button onClick={() => navigator.clipboard.writeText(image.url)}>
            {t("Copy link", "คัดลอกลิงก์")}
          </Button>
          <a download={code + ".png"} href={image.png}>
            PNG
          </a>
          <a download={code + ".svg"} href={image.svg}>
            SVG
          </a>
        </div>
      </div>
    </div>
  );
}
export function Signs() {
  const { lang, t } = useAdmin();
  const { data, refresh } = useResource<{ items: Sign[] }>("signs");
  const { save, busy } = useSave(refresh);
  const [sign, setSign] = useState<Sign>(blank);
  const [editing, setEditing] = useState(false);
  const edit = (value: Partial<Sign>) => setSign({ ...sign, ...value });
  function select(s: Sign) {
    setSign(s);
    setEditing(!!s.code);
  }
  return (
    <>
      <div className="panel">
        <TextField
          select
          label={t("Choose a sign", "เลือกป้าย")}
          value={editing ? sign.code : ""}
          onChange={(e) =>
            select(data?.items.find((s) => s.code === e.target.value) ?? blank)
          }
        >
          <MenuItem value="">{t("Create new", "สร้างป้ายใหม่")}</MenuItem>
          {data?.items.map((s) => (
            <MenuItem key={s.code} value={s.code}>
              {s.label[lang]} · {s.code}
            </MenuItem>
          ))}
        </TextField>
        <div className="row">
          <TextField
            label={t("Code", "รหัส")}
            value={sign.code}
            disabled={editing}
            onChange={(e) => edit({ code: e.target.value })}
          />
          <TextField
            label={t("Location", "ตำแหน่งติดตั้ง")}
            value={sign.location}
            onChange={(e) => edit({ location: e.target.value })}
          />
        </div>
        <div className="row">
          {sign.label.map((label, i) => (
            <TextField
              key={i}
              label={i ? "ชื่อป้าย TH" : "Label EN"}
              value={label}
              onChange={(e) =>
                edit({
                  label: sign.label.map((s, j) =>
                    i === j ? e.target.value : s,
                  ),
                })
              }
            />
          ))}
        </div>
        <div className="row">
          <TextField
            select
            label={t("Destination", "ปลายทาง")}
            value={sign.destination}
            onChange={(e) => edit({ destination: e.target.value })}
          >
            {["HOME", "TOURS", "TOUR_DETAIL", "MY_TRIP", "CHAT"].map((d) => (
              <MenuItem key={d} value={d}>
                {d}
              </MenuItem>
            ))}
          </TextField>
          {sign.destination === "TOUR_DETAIL" && (
            <TextField
              select
              label={t("Tour", "ทัวร์")}
              value={sign.trip}
              onChange={(e) => edit({ trip: +e.target.value })}
            >
              {trips.map((s, i) => (
                <MenuItem key={i} value={i}>
                  {s.name[lang]}
                </MenuItem>
              ))}
            </TextField>
          )}
        </div>
        <div className="row">
          <TimeField
            label={t("Start", "เริ่ม")}
            value={sign.startsAt}
            change={(startsAt) => edit({ startsAt })}
          />
          <TimeField
            label={t("End", "สิ้นสุด")}
            value={sign.expiresAt}
            change={(expiresAt) => edit({ expiresAt })}
          />
        </div>
        <FormControlLabel
          label={t("Enabled", "เปิดใช้")}
          control={
            <Checkbox
              checked={sign.enabled}
              onChange={(e) => edit({ enabled: e.target.checked })}
            />
          }
        />
        <Button
          variant="contained"
          disabled={
            busy ||
            !sign.code ||
            (!editing && data?.items.some((s) => s.code === sign.code))
          }
          onClick={async () => {
            if (await save("sign", { value: sign })) setEditing(true);
          }}
        >
          {t("Save sign", "บันทึกป้าย")}
        </Button>
        {editing && <Code key={sign.code} code={sign.code} />}
      </div>
    </>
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
