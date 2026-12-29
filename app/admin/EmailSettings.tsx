"use client";

import { useState } from "react";
import {
  Alert,
  Button,
  CircularProgress,
  MenuItem,
  TextField,
} from "@mui/material";
import { Mail, Settings2 } from "lucide-react";
import { useAdmin, useResource, useSave } from "./client";
import { localTime } from "../platform";
import type { emailInfo } from "../server/email";
import styles from "./ConfigPreview.module.css";

type Data = Awaited<ReturnType<typeof emailInfo>> & {
  preview: { enabled: boolean; subject: string; text: string };
};

export default function EmailSettings() {
  const { data, refresh } = useResource<Data>("get", "admin/email");
  return data ? (
    <Editor key={data.version} data={data} refresh={refresh} />
  ) : (
    <CircularProgress />
  );
}

function Editor({
  data,
  refresh,
}: {
  data: Data;
  refresh: () => Promise<void>;
}) {
  const { t, lang, session } = useAdmin();
  const { save, busy } = useSave(refresh, "admin/email");
  const [value, setValue] = useState(data.value);
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const { setup, preview } = data;
  const live = value.deliveryMode === "LIVE";
  const changed = JSON.stringify(value) !== JSON.stringify(data.value);
  const canSend =
    setup.ready &&
    value.fromAddress === setup.approved &&
    value.replyTo.trim().toLowerCase().split("@")[1] ===
      setup.approved?.split("@")[1];
  const edit = (patch: Partial<Data["value"]>) => {
    setConfirm(false);
    setValue({ ...value, ...patch });
  };
  const modes = {
    OFF: t("Off", "ปิดการส่ง"),
    SIMULATE: t("Simulation", "จำลองการส่ง"),
    LIVE: t("Live via Resend", "ส่งจริงผ่าน Resend"),
    BLOCKED: t("Delivery blocked", "ระงับการส่ง"),
  };
  const readiness = [
    ["Vercel Production", setup.production],
    ["RESEND_API_KEY", setup.hasKey],
    ["TTB_EMAIL_FROM", !!setup.approved],
  ] as const;
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!confirm) return setConfirm(true);
        if (busy || !changed || (live && !canSend)) return;
        await save("save", {
          value,
          reason,
          version: data.version,
          environment: session.environment,
          confirmLive: live,
        });
        setConfirm(false);
      }}
    >
      <section className="panel">
        <div className={styles.line}>
          <strong className={styles.label}>
            <Mail size={18} />
            {t("Email delivery", "การส่งอีเมล")}
          </strong>
          <span className={data.status === "LIVE" ? styles.on : styles.off}>
            {modes[data.status]}
          </span>
        </div>
        <small>
          {session.environment} · v{data.version} · {data.actor}
          {data.version > 0 && " · " + localTime(data.createdAt, lang)}
        </small>
        <TextField
          select
          required
          label={t("Delivery mode", "โหมดการส่ง")}
          value={value.deliveryMode}
          onChange={(e) => {
            const deliveryMode = e.target
              .value as Data["value"]["deliveryMode"];
            if (deliveryMode === "LIVE" && setup.approved)
              edit({
                deliveryMode,
                fromAddress: setup.approved,
                replyTo: value.replyTo.endsWith(".invalid")
                  ? setup.approved
                  : value.replyTo,
              });
            else edit({ deliveryMode });
          }}
        >
          <MenuItem value="SIMULATE">{modes.SIMULATE} · mock-email</MenuItem>
          <MenuItem disabled={!setup.ready} value="LIVE">
            {modes.LIVE}
          </MenuItem>
          <MenuItem value="OFF">{modes.OFF}</MenuItem>
        </TextField>
        <small>
          {live
            ? t(
                "Applies to new booking messages, reminders and verification codes. Schedule the notification worker for reminders.",
                "ใช้กับอีเมลการจองใหม่ งานเตือน และรหัสยืนยัน ต้องตั้งเวลาทำงานสำหรับการแจ้งเตือน",
              )
            : value.deliveryMode === "OFF"
              ? t(
                  "Booking email and verification codes are off. In-app notices stay on.",
                  "ปิดอีเมลการจองและรหัสยืนยัน การแจ้งเตือนในเว็บยังทำงาน",
                )
              : t(
                  "Email stays in the test mailbox. Nothing is sent to passengers.",
                  "ระบบจำลองการส่งเท่านั้น ผู้โดยสารจะไม่ได้รับอีเมลจริง",
                )}
        </small>
        <div className={styles.grid}>
          <TextField
            required
            label={t("Sender name", "ชื่อผู้ส่ง")}
            value={value.fromName}
            onChange={(e) => edit({ fromName: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
          <TextField
            required
            type="email"
            label={t("From address", "อีเมลผู้ส่ง")}
            value={value.fromAddress}
            onChange={(e) => edit({ fromAddress: e.target.value })}
            slotProps={{ input: { readOnly: live } }}
          />
          <TextField
            required
            type="email"
            label={t("Reply-to address", "อีเมลรับคำตอบ")}
            value={value.replyTo}
            onChange={(e) => edit({ replyTo: e.target.value })}
            helperText={
              live ? t("Use the sender’s domain.", "ใช้โดเมนเดียวกับผู้ส่ง") : ""
            }
          />
        </div>
        <div className={styles.grid}>
          <TextField
            select
            required
            label={t("Retries for temporary errors", "ลองใหม่เมื่อขัดข้องชั่วคราว")}
            value={value.maxRetries}
            onChange={(e) => edit({ maxRetries: Number(e.target.value) })}
          >
            {[0, 1, 2].map((n) => (
              <MenuItem key={n} value={n}>
                {n} {t("retries", "ครั้ง")}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            required
            type="number"
            label={t("Quota alert (%)", "แจ้งเตือนโควตา (%)")}
            value={
              Number.isFinite(value.quotaAlertPercent)
                ? value.quotaAlertPercent
                : ""
            }
            slotProps={{ htmlInput: { min: 1, max: 100, step: 1 } }}
            onChange={(e) =>
              edit({
                quotaAlertPercent:
                  e.target.value === "" ? NaN : Number(e.target.value),
              })
            }
          />
        </div>
        <section
          className={styles.preview}
          aria-label={t("Email preview", "ตัวอย่างอีเมล")}
        >
          <strong className={styles.label}>
            <Mail size={16} />
            {t("Live preview · Sample booking", "ตัวอย่างแบบสด · การจองตัวอย่าง")}
          </strong>
          <div className={styles.content}>
            <span>
              {value.fromName} &lt;{value.fromAddress}&gt;
            </span>
            <small>
              {t("Reply to", "ตอบกลับ")} · {value.replyTo}
            </small>
            <strong>{preview.subject}</strong>
            <p className={styles.body}>{preview.text}</p>
          </div>
          {!preview.enabled && (
            <small>
              {t(
                "Confirmation template is disabled.",
                "ปิดการใช้งานแม่แบบยืนยันการจองอยู่",
              )}
            </small>
          )}
          <a href="/admin?area=notifications/templates">
            {t("Edit message templates", "แก้ไขแม่แบบข้อความ")}
          </a>
        </section>
      </section>
      <section className="panel">
        <strong className={styles.label}>
          <Settings2 size={18} />
          {t("Resend setup", "การตั้งค่า Resend")}
        </strong>
        {readiness.map(([name, ok]) => (
          <div key={name} className={styles.line}>
            <span>{name}</span>
            <b className={ok ? styles.on : styles.off}>
              {ok
                ? t("Configured", "ตั้งค่าแล้ว")
                : t("Required for live sending", "ต้องตั้งค่าเพื่อส่งจริง")}
            </b>
          </div>
        ))}
        <small>
          {t(
            "Verify the sender domain in Resend. Set both variables in Vercel Production and redeploy. Keep API keys out of this form.",
            "ยืนยันโดเมนผู้ส่งใน Resend ตั้งค่าตัวแปรทั้งสองใน Vercel Production แล้ว Deploy ใหม่ เก็บ API key ไว้บนเซิร์ฟเวอร์เท่านั้น",
          )}
        </small>
        {data.quotas.some((q) => q.used !== null) && (
          <div className={styles.grid}>
            {data.quotas.map(({ used, limit }, i) => (
              <Alert
                key={i}
                severity={
                  used !== null && used * 100 >= limit * value.quotaAlertPercent
                    ? "warning"
                    : "info"
                }
              >
                {i
                  ? t("Monthly usage", "ใช้เดือนนี้")
                  : t("Daily usage (UTC)", "ใช้วันนี้ (UTC)")}{" "}
                · {used ?? "—"} / {limit}
              </Alert>
            ))}
          </div>
        )}
        <TextField
          required
          label={t("Reason for change", "เหตุผลที่แก้ไข")}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setConfirm(false);
          }}
          slotProps={{ htmlInput: { minLength: 2, maxLength: 300 } }}
        />
        {live && !canSend && (
          <Alert severity="error">
            {t(
              "Check the live sender setup and reply-to domain.",
              "ตรวจสอบการตั้งค่าผู้ส่งจริงและโดเมนรับคำตอบ",
            )}
          </Alert>
        )}
        {confirm && (
          <Alert severity="warning">
            {live
              ? t(
                  "Allow real emails to passengers in Production?",
                  "อนุญาตให้ส่งอีเมลจริงถึงผู้โดยสารใน Production หรือไม่",
                )
              : t(
                  "Apply this delivery mode now?",
                  "ใช้การตั้งค่าการส่งอีเมลนี้ทันทีหรือไม่",
                )}{" "}
            · {modes[value.deliveryMode]}
          </Alert>
        )}
        <div className="actions">
          <Button
            type="submit"
            variant="contained"
            disabled={
              busy || !changed || reason.trim().length < 2 || (live && !canSend)
            }
          >
            {confirm
              ? t("Confirm publication", "ยืนยันเผยแพร่")
              : t("Save settings", "บันทึกการตั้งค่า")}
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              setValue(data.value);
              setReason("");
              setConfirm(false);
            }}
          >
            {t("Reset", "คืนค่าเดิม")}
          </Button>
        </div>
      </section>
    </form>
  );
}
