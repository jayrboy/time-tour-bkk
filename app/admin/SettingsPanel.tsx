"use client";
import { useState } from "react";
import {
  TextField,
  Button,
  Checkbox,
  FormControlLabel,
  Alert,
  MenuItem,
  CircularProgress,
} from "@mui/material";
import { useAdmin, useResource, useSave } from "./client";
import {
  asBangkokInput,
  fromBangkokInput,
  localTime,
  renderTemplate,
} from "../platform";
import type { Values } from "../server/settings";
import { amounts, calculate } from "../server/booking-rules";

type Data = {
  active: { _id: number; values: Values; actor: string; createdAt: string };
  draft: { patch: Partial<Values>; reason: string } | null;
  templates: {
    event: string;
    audience: string;
    channel: string;
    locale: string;
  }[];
  preview: Record<string, Record<string, string | number>>;
};
export default function SettingsPanel({ area }: { area: string }) {
  const { data, refresh } = useResource<Data>("config");
  return data ? (
    <Editor key={data.active._id} data={data} area={area} refresh={refresh} />
  ) : (
    <CircularProgress />
  );
}
function Editor({
  area,
  data,
  refresh,
}: {
  area: string;
  data: Data;
  refresh: () => Promise<void>;
}) {
  const { lang, t, session } = useAdmin();
  const { active, draft } = data;
  const [v, set] = useState<Values>({ ...active.values, ...draft?.patch });
  const [reason, setReason] = useState(draft?.reason || "");
  const [tour, setTour] = useState(0);
  const [index, select] = useState(0);
  const [confirm, confirmPublish] = useState(false);
  const { save, busy } = useSave(refresh);
  const changes = session.canEdit.filter(
    (k) =>
      JSON.stringify(v[k as keyof Values]) !==
      JSON.stringify(active.values[k as keyof Values]),
  );
  const patch = Object.fromEntries(
    changes.map((k) => [k, v[k as keyof Values]]),
  );
  const payload = {
    version: active._id,
    patch,
    reason,
    environment: session.environment,
  };
  function edit(values: Partial<Values>) {
    set({ ...v, ...values });
    confirmPublish(false);
  }
  function updateTour(values: Partial<Values["tours"][number]>) {
    edit({
      tours: v.tours.map((s, i) => (i === tour ? { ...s, ...values } : s)),
    });
  }
  const toggle = (
    key: "discountEnabled" | "ai" | "chat" | "qr" | "reminders",
    label: string,
  ) => (
    <FormControlLabel
      control={
        <Checkbox
          checked={v[key]}
          onChange={(e) => edit({ [key]: e.target.checked })}
        />
      }
      label={label}
    />
  );
  const number = (
    key: "baseFare" | "extraFare" | "discount" | "quoteMinutes" | "leadMinutes",
    label: string,
    min: number,
    max: number,
    step = 1,
  ) => (
    <TextField
      type="number"
      label={label}
      value={Number.isFinite(v[key]) ? v[key] : ""}
      slotProps={{ htmlInput: { min, max, step } }}
      onChange={(e) =>
        edit({ [key]: e.target.value === "" ? NaN : Number(e.target.value) })
      }
    />
  );
  const temp = v.templates[index],
    meta = data.templates[index];
  const updateTemplate = (value: Partial<typeof temp>) =>
    edit({
      templates: v.templates.map((item, i) =>
        i === index ? { ...item, ...value } : item,
      ),
    });
  const preview = () => {
    try {
      return renderTemplate(
        temp.heading + "\n\n" + temp.body,
        data.preview[meta.locale],
      );
    } catch {
      return t("Invalid template variable", "ตัวแปรในแม่แบบไม่ถูกต้อง");
    }
  };
  const prices = () => {
    try {
      return [false, true].map((extra) => {
        const web = amounts(calculate(v, extra, "WEB")),
          manual = amounts(calculate(v, extra, "ADMIN"));
        return (
          <div className="preview" key={String(extra)}>
            <b>{extra ? "Siam BTS" : "Victory Monument BTS"}</b>
            <p>
              WEB ฿{web.subtotal} − ฿{web.discountAmount} = ฿{web.total} · ADMIN
              ฿{manual.total}
            </p>
          </div>
        );
      });
    } catch {
      return (
        <Alert severity="error">{t("Invalid pricing", "ราคาไม่ถูกต้อง")}</Alert>
      );
    }
  };
  return (
    <>
      <div className="panel">
        <small>
          {session.environment} · v{active._id} · {active.actor}{" "}
          {active._id > 1 && localTime(active.createdAt, lang)}
        </small>
        {draft && (
          <Alert severity="info">
            {t("Your unpublished draft is loaded.", "แสดงร่างที่ยังไม่ได้เผยแพร่")}
          </Alert>
        )}
        {area === "pricing" && (
          <>
            <div className="row">
              {number(
                "baseFare",
                t("Private car (THB)", "ราคารถเหมา (บาท)"),
                0.01,
                1000000,
                0.01,
              )}
              {number(
                "extraFare",
                t("Extra pickup (THB)", "ค่ารับพิเศษ (บาท)"),
                0,
                1000000,
                0.01,
              )}
            </div>
            <h3>{t("Online booking discount", "ส่วนลดจองผ่านเว็บ")}</h3>
            <div className="row">
              {toggle("discountEnabled", t("Enabled", "เปิดใช้งาน"))}
              {number("discount", t("Discount (%)", "ส่วนลด (%)"), 0, 100, 0.01)}
            </div>
            <div className="row">
              {(["discountStart", "discountEnd"] as const).map((k, i) => (
                <TextField
                  key={k}
                  type="datetime-local"
                  slotProps={{ inputLabel: { shrink: true } }}
                  label={
                    (i ? t("End", "สิ้นสุด") : t("Start", "เริ่ม")) + " · UTC+7"
                  }
                  value={asBangkokInput(v[k])}
                  onChange={(e) =>
                    edit({ [k]: fromBangkokInput(e.target.value) })
                  }
                />
              ))}
            </div>
            <h3>{t("Preview during promotion", "ตัวอย่างในช่วงโปรโมชัน")}</h3>
            {prices()}
          </>
        )}
        {area === "developer/settings" && (
          <>
            {toggle("chat", t("Passenger chat", "แชตผู้โดยสาร"))}
            {toggle("ai", t("Automatic replies", "ตอบกลับอัตโนมัติ"))}
            {toggle("qr", t("QR redirects (/q/)", "ลิงก์ป้าย QR เดิม (/q/)"))}
            {number(
              "quoteMinutes",
              t("Quote validity · 1–60 minutes", "อายุใบเสนอราคา 1–60 นาที"),
              1,
              60,
            )}
            <TextField
              select
              label={t("Email simulation", "จำลองการส่งอีเมล")}
              value={v.simulation}
              onChange={(e) =>
                edit({ simulation: e.target.value as Values["simulation"] })
              }
            >
              {["OK", "TIMEOUT", "BOUNCE", "QUOTA", "TEMPORARY"].map((k) => (
                <MenuItem key={k} value={k}>
                  {k}
                </MenuItem>
              ))}
            </TextField>
          </>
        )}
        {area === "notifications/rules" && (
          <>
            {toggle("reminders", t("Trip-day reminders", "เตือนวันเดินทาง"))}
            {number(
              "leadMinutes",
              t("Minutes before meeting · 1–1440", "นาทีก่อนนัด 1–1440"),
              1,
              1440,
            )}
            <p>
              {t(
                "Applies to upcoming reminders. Earliest send time is midnight in Bangkok on the meeting date.",
                "ใช้กับงานเตือนที่ยังไม่ส่ง เริ่มส่งได้ตั้งแต่เที่ยงคืนวันนัดตามเวลาไทย",
              )}
            </p>
          </>
        )}
        {area === "tours" && (
          <>
            <TextField
              select
              label={t("Tour", "ทัวร์")}
              value={tour}
              onChange={(e) => setTour(Number(e.target.value))}
            >
              {v.tours.map((s, i) => (
                <MenuItem key={i} value={i}>
                  {s.name[lang]}
                </MenuItem>
              ))}
            </TextField>
            <FormControlLabel
              label={t("Published", "เปิดขาย")}
              control={
                <Checkbox
                  checked={v.tours[tour].active}
                  onChange={(e) => updateTour({ active: e.target.checked })}
                />
              }
            />
            {[v.tours[tour].name, ...v.tours[tour].stops].map((pair, row) => (
              <div className="row" key={row}>
                {pair.map((value, i) => (
                  <TextField
                    key={i}
                    label={
                      (row ? t("Stop ", "จุดที่ ") + row : t("Title", "ชื่อทัวร์")) +
                      (i ? " · TH" : " · EN")
                    }
                    value={value}
                    onChange={(e) => {
                      const edited = pair.map((s, k) =>
                        k === i ? e.target.value : s,
                      );
                      if (row === 0) updateTour({ name: edited });
                      else
                        updateTour({
                          stops: v.tours[tour].stops.map((s, j) =>
                            row === j + 1 ? edited : s,
                          ),
                        });
                    }}
                  />
                ))}
              </div>
            ))}
          </>
        )}
        {area === "notifications/templates" && (
          <>
            <TextField
              select
              label={t(
                "Event · recipient · channel · language",
                "เหตุการณ์ · กลุ่ม · ช่องทาง · ภาษา",
              )}
              value={index}
              onChange={(e) => select(Number(e.target.value))}
            >
              {data.templates.map((s, i) => (
                <MenuItem key={i} value={i}>
                  {s.event} · {s.audience} · {s.channel} · {s.locale}
                </MenuItem>
              ))}
            </TextField>
            <FormControlLabel
              label={t("Enabled", "เปิดส่ง")}
              control={
                <Checkbox
                  checked={temp.enabled}
                  onChange={(e) =>
                    updateTemplate({ enabled: e.target.checked })
                  }
                />
              }
            />
            <TextField
              label={t("Subject", "หัวข้อ")}
              value={temp.heading}
              onChange={(e) => updateTemplate({ heading: e.target.value })}
            />
            <TextField
              label={t("Message", "ข้อความ")}
              multiline
              rows={6}
              value={temp.body}
              onChange={(e) => updateTemplate({ body: e.target.value })}
            />
            <small>
              {t("Test preview · sample data", "ตัวอย่างจากข้อมูลจำลอง")}
            </small>
            <div className="preview">{preview()}</div>
          </>
        )}
      </div>
      <div className="panel">
        <TextField
          label={t("Reason for change", "เหตุผลที่แก้ไข")}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            confirmPublish(false);
          }}
        />
        <small>{changes.join(" · ")}</small>
        {confirm && (
          <Alert severity="warning">
            {t(
              `Publish these changes to ${session.environment} now?`,
              `เผยแพร่การแก้ไขทั้งหมดไปยัง ${session.environment} ตอนนี้หรือไม่`,
            )}
          </Alert>
        )}
        <div className="actions">
          <Button
            disabled={busy || !changes.length || reason.trim().length < 2}
            variant="outlined"
            onClick={() => save("draft", payload)}
          >
            {t("Save draft", "บันทึกร่าง")}
          </Button>
          <Button
            variant="contained"
            disabled={busy || !changes.length || reason.trim().length < 2}
            onClick={() =>
              confirm ? save("publish", payload) : confirmPublish(true)
            }
          >
            {confirm
              ? t("Confirm publication", "ยืนยันเผยแพร่")
              : t("Publish", "เผยแพร่")}
          </Button>
        </div>
      </div>
    </>
  );
}
