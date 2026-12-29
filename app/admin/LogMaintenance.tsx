"use client";

import { useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Archive, Download, FileCheck2, Trash2 } from "lucide-react";
import type {
  LogBackup,
  LogKind,
  LogPreview,
  LogResult,
} from "../log-maintenance";
import { today } from "../trips";
import { calendarDate } from "../passenger/model";
import { api, useAdmin } from "./client";

type Props = { kind?: LogKind; onCleared: () => void };
type Receipt = { token: string; filename: string; checksum: string };

async function digest(file: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function download({ content, filename, token }: LogBackup) {
  const file = new Blob([content], { type: "application/json" });
  const checksum = await digest(file);
  const link = document.createElement("a");
  link.download = filename;
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return { token, filename, checksum };
}

function LogDialog({
  kind: fixed,
  onCleared,
  close,
}: Props & { close: () => void }) {
  const { t, session, notify, lang } = useAdmin();
  const picker = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<LogKind>(fixed ?? "audit");
  const [before, setBefore] = useState(() =>
    new Date(Date.parse(today()) - 90 * 86400000).toISOString().slice(0, 10),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<LogPreview>();
  const [backup, setBackup] = useState<Receipt>();
  const [verified, setVerified] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [result, setResult] = useState<LogResult>();
  const ready = verified && confirm === "CLEAR";
  const invalid = !before || before > today();
  const audit = t("Activity log", "บันทึกกิจกรรม");
  const email = t("Email history", "ประวัติอีเมล");

  function reset() {
    setPreview(undefined);
    setBackup(undefined);
    setVerified(false);
    setConfirm("");
    setResult(undefined);
    setError("");
  }

  async function run(action: "logPreview" | "logBackup" | "logClear") {
    if (busy || invalid) return;
    setBusy(true);
    setError("");
    const filter = { kind, before };
    try {
      if (action === "logPreview") {
        reset();
        setPreview(await api<LogPreview>(action, filter));
      } else if (action === "logBackup") {
        const bundle = await api<LogBackup>(action, filter);
        const receipt = await download(bundle);
        setPreview({
          count: bundle.count,
          total: bundle.total,
          bytes: bundle.bytes,
        });
        setBackup(receipt);
      } else if (backup && ready) {
        const cleared = await api<LogResult>(action, {
          ...filter,
          token: backup.token,
          checksum: backup.checksum,
          confirm,
        });
        reset();
        setResult(cleared);
        onCleared();
      }
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      if (code === "LOGIN") notify(e);
      if (action === "logClear" || code === "STALE") reset();
      setError(
        code === "STALE"
          ? t(
              "Your backup expired or the logs changed. Preview again and save a new backup.",
              "หมดเวลายืนยันหรือข้อมูลเปลี่ยนไป กรุณาตรวจสอบและสำรองใหม่",
            )
          : action === "logClear"
            ? t(
                "Could not confirm the result. Preview the logs again before retrying.",
                "ยืนยันผลการล้างไม่ได้ กรุณาตรวจสอบรายการอีกครั้งก่อนทำซ้ำ",
              )
            : t(
                "Could not prepare the logs. Please try again.",
                "เตรียมข้อมูลไม่ได้ กรุณาลองอีกครั้ง",
              ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function verify(file?: File) {
    if (!backup || !file || busy) return;
    setBusy(true);
    setVerified(false);
    setConfirm("");
    setError("");
    try {
      if (
        file.size <= 1024 * 1024 &&
        file.size === preview?.bytes &&
        (await digest(file)) === backup.checksum
      ) {
        setVerified(true);
      } else {
        setError(
          t("The file does not match this backup.", "ไฟล์ไม่ตรงกับข้อมูลสำรองชุดนี้"),
        );
      }
    } catch {
      setError(t("Could not read the file.", "อ่านไฟล์ไม่ได้ กรุณาเลือกไฟล์อีกครั้ง"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="log-title"
      onClose={() => {
        if (!busy) close();
      }}
      slotProps={{ paper: { sx: { m: { xs: 1.5, sm: 4 }, width: "100%" } } }}
    >
      <DialogTitle id="log-title">
        {t("Back up and clear logs", "สำรองและล้างประวัติ")}
        <Typography
          component="span"
          sx={{ display: "block" }}
          variant="body2"
          color="text.secondary"
        >
          {session.environment}
          {fixed && " · " + (fixed === "audit" ? audit : email)}
        </Typography>
      </DialogTitle>
      <DialogContent dividers aria-busy={busy}>
        <Stack spacing={2}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ pt: 0.5 }}
          >
            {!fixed && (
              <TextField
                select
                required
                fullWidth
                size="small"
                label={t("Log type", "ประเภทประวัติ")}
                value={kind}
                disabled={busy}
                slotProps={{ select: { native: true } }}
                onChange={(e) => {
                  reset();
                  setKind(e.target.value as LogKind);
                }}
              >
                <option value="audit">{audit}</option>
                <option value="email">{email}</option>
              </TextField>
            )}
            <TextField
              type="date"
              required
              size="small"
              fullWidth
              label={t("Before date (UTC+7)", "ก่อนวันที่ (เวลาไทย)")}
              value={before}
              error={invalid}
              disabled={busy}
              helperText={
                invalid
                  ? t("Choose today or earlier.", "เลือกวันนี้หรือวันก่อนหน้า")
                  : undefined
              }
              slotProps={{
                inputLabel: { shrink: true },
                htmlInput: { max: today() },
              }}
              onChange={(e) => {
                reset();
                setBefore(e.target.value);
              }}
            />
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {kind === "email"
              ? t(
                  "Only finished email history is cleared. Send IDs, queued messages, retries and bounces are kept to prevent duplicate delivery.",
                  "ล้างเฉพาะประวัติอีเมลที่สิ้นสุดแล้ว เก็บรหัสป้องกันส่งซ้ำ อีเมลรอส่ง รอลองใหม่ และอีเมลตีกลับไว้",
                )
              : t(
                  "Includes all activity before the selected date, regardless of search filters. Bookings and customer records are kept.",
                  "รวมทุกกิจกรรมก่อนวันที่เลือก โดยไม่ใช้ตัวกรองการค้นหา ข้อมูลการจองและข้อมูลลูกค้าจะยังอยู่ครบ",
                )}
          </Typography>
          {result && (
            <Alert severity="success" data-testid="log-success">
              {t(
                `Cleared ${result.deleted} records. ${result.remaining} remaining.`,
                `ล้างแล้ว ${result.deleted} รายการ เหลืออีก ${result.remaining} รายการ`,
              )}
            </Alert>
          )}
          {preview && (
            <Stack
              role="status"
              data-testid="log-summary"
              sx={{ p: 1.5, borderRadius: 1, bgcolor: "#edf6f3" }}
            >
              <Typography variant="body2" sx={{ mb: 1, textAlign: "center" }}>
                {t("Before ", "ก่อนวันที่ ")}
                {calendarDate(before, lang)} · 00:00 (UTC+7)
              </Typography>
              {preview.count ? (
                <Box
                  component="table"
                  aria-label={t("Backup summary", "สรุปไฟล์สำรอง")}
                  sx={{
                    width: "100%",
                    textAlign: "center",
                    fontVariantNumeric: "tabular-nums",
                    "& th": {
                      fontSize: 13,
                      color: "text.secondary",
                      fontWeight: 500,
                    },
                    "& td": { fontWeight: 700, fontSize: 15 },
                  }}
                >
                  <thead>
                    <tr>
                      <th scope="col">{t("Matched", "ตรงเงื่อนไข")}</th>
                      <th scope="col">{t("This batch", "สำรองรอบนี้")}</th>
                      <th scope="col">{t("JSON size", "ขนาด JSON")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{preview.total.toLocaleString("en-US")}</td>
                      <td>{preview.count}</td>
                      <td>{(preview.bytes / 1024).toFixed(1)} KiB</td>
                    </tr>
                  </tbody>
                </Box>
              ) : (
                <strong>
                  {t("No matching records", "ไม่มีรายการที่ตรงเงื่อนไข")}
                </strong>
              )}
              {preview.total > preview.count && (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {t(
                    "Oldest first. Only this batch will be cleared. Repeat for the next batch.",
                    "เริ่มจากเก่าสุด ล้างเฉพาะรอบนี้ แล้วทำซ้ำเพื่อจัดการชุดถัดไป",
                  )}
                </Typography>
              )}
            </Stack>
          )}
          {!!preview?.count && (
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {t(
                "Keep the backup private. You can close this window after downloading to keep the logs.",
                "เก็บไฟล์สำรองไว้ในที่ปลอดภัย หากต้องการสำรองอย่างเดียว ให้ปิดหน้าต่างหลังดาวน์โหลด",
              )}
              {backup && (
                <>
                  <br />
                  <strong>{backup.filename}</strong>
                </>
              )}
            </Typography>
          )}
          {backup && (
            <>
              <Button
                variant="outlined"
                startIcon={<FileCheck2 size={17} />}
                aria-description={t(
                  "Required to clear logs",
                  "จำเป็นสำหรับการล้างประวัติ",
                )}
                disabled={busy}
                onClick={() => picker.current?.click()}
              >
                {t(
                  "Select downloaded file to verify",
                  "เลือกไฟล์ที่ดาวน์โหลดเพื่อตรวจสอบ",
                )}
                <span aria-hidden="true">&nbsp;*</span>
              </Button>
              <input
                hidden
                type="file"
                ref={picker}
                accept=".json,application/json"
                data-testid="log-file"
                onChange={(e) => {
                  void verify(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {verified && (
                <Alert severity="success" data-testid="log-verified">
                  {t(
                    "Backup verified on this device.",
                    "ตรวจสอบไฟล์ในเครื่องแล้ว ข้อมูลตรงกัน",
                  )}
                </Alert>
              )}
            </>
          )}
          {error && (
            <Alert severity="error" data-testid="log-error">
              {error}
            </Alert>
          )}
          {backup && (
            <TextField
              size="small"
              required
              label={t("Type CLEAR to confirm", "พิมพ์ CLEAR เพื่อยืนยัน")}
              autoComplete="off"
              value={confirm}
              disabled={busy || !verified}
              slotProps={{
                htmlInput: { "data-testid": "log-confirm", spellCheck: false },
              }}
              onChange={(e) => setConfirm(e.target.value)}
              helperText={t(
                "Clearing is permanent. Confirm within 10 minutes of downloading.",
                "การล้างไม่สามารถย้อนกลับได้ กรุณายืนยันภายใน 10 นาทีหลังดาวน์โหลด",
              )}
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2, py: 1.5 }}>
        <Button onClick={close} disabled={busy}>
          {t("Close", "ปิด")}
        </Button>
        {backup ? (
          <Button
            variant="contained"
            color="error"
            startIcon={<Trash2 size={17} />}
            data-testid="log-clear"
            disabled={busy || !ready}
            onClick={() => run("logClear")}
          >
            {t("Clear this batch", "ล้างรายการชุดนี้")}
          </Button>
        ) : preview?.count ? (
          <Button
            variant="contained"
            startIcon={<Download size={17} />}
            data-testid="log-backup"
            loading={busy}
            onClick={() => run("logBackup")}
          >
            {t("Download backup", "ดาวน์โหลดไฟล์สำรอง")}
          </Button>
        ) : (
          <Button
            variant="contained"
            data-testid="log-preview"
            disabled={invalid}
            loading={busy}
            onClick={() => run("logPreview")}
          >
            {t("Preview logs", "ตรวจสอบรายการ")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export function LogMaintenance(props: Props) {
  const { t, session } = useAdmin();
  const [open, setOpen] = useState(false);
  if (session.user.role !== "admin") return null;
  return (
    <>
      <Button
        variant="outlined"
        data-testid="log-open"
        startIcon={<Archive size={17} />}
        onClick={() => setOpen(true)}
      >
        {t("Back up and clear logs", "สำรองและล้างประวัติ")}
      </Button>
      {open && <LogDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}
