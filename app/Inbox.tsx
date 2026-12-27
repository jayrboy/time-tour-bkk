"use client";
import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Alert,
  TextField,
  Stack,
  MenuItem,
} from "@mui/material";
import { Bell, X } from "lucide-react";
import type { Notice } from "./server/notifications";
import { localTime } from "./platform";
type Props = { lang: number; onTrips: () => void; onChat: () => void };
export default function Inbox({ lang, onTrips, onChat }: Props) {
  const t = (en: string, th: string) => (lang ? th : en);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Notice[]; refs: string[] }>({
    items: [],
    refs: [],
  });
  const [mode, setMode] = useState("recover"),
    [ref, setRef] = useState(""),
    [email, setEmail] = useState(""),
    [requested, setRequested] = useState(false),
    [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false);
  const call = useCallback(
    async (action: string, payload: object = {}) => {
      const result = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, lang, ...payload }),
      });
      const response = await result.json();
      if (!result.ok) throw Error(response.error);
      return response;
    },
    [lang],
  );
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const value = await call("list");
        if (active) setData(value);
      } catch {
        if (open && active) setFeedback("ERROR");
      }
    }
    const start = setTimeout(
      () => {
        if (
          new URLSearchParams(location.search).get("panel") === "notifications"
        ) {
          setOpen(true);
          history.replaceState(null, "", "/");
        }
        void load();
      },
      open ? 0 : 850,
    );
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearTimeout(start);
      clearInterval(timer);
    };
  }, [call, open]);
  async function submit(form: FormData) {
    setBusy(true);
    setFeedback("");
    try {
      const action =
        mode === "resend" ? "resend" : requested ? "verify" : "request";
      await call(action, {
        ref,
        email,
        mode,
        key: crypto.randomUUID(),
        code: form.get("code"),
      });
      if (action === "request") {
        setRequested(true);
        setFeedback("REQUESTED");
      } else if (action === "resend") setFeedback("RESENT");
      else {
        setRequested(false);
        setOpen(false);
        setRef("");
        setEmail("");
        onTrips();
      }
    } catch (e) {
      setFeedback((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const label = t("Notifications", "การแจ้งเตือน");
  const messages: Record<string, string> = {
    REQUESTED: t(
      "If the details match, a code is available for 10 minutes in the simulated mailbox. No email is sent.",
      "หากข้อมูลตรงกัน รหัสในกล่องอีเมลจำลองจะใช้ได้ 10 นาที ระบบไม่ส่งอีเมลจริง",
    ),
    RESENT: t("A simulated email was queued.", "สร้างอีเมลจำลองใหม่แล้ว"),
    CODE: t("Incorrect or expired code", "รหัสไม่ถูกต้องหรือหมดอายุ"),
    LIMIT: t(
      "Too many attempts. Try again later.",
      "ลองหลายครั้งเกินไป กรุณารอสักครู่",
    ),
  };
  return (
    <>
      <IconButton
        aria-label={label}
        color="inherit"
        onClick={() => setOpen(true)}
      >
        <Badge
          color="error"
          badgeContent={data.items.filter((n) => !n.read).length}
        >
          <Bell size={20} />
        </Badge>
      </IconButton>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>
          {label}
          <IconButton
            aria-label={t("Close", "ปิด")}
            sx={{ float: "right" }}
            onClick={() => setOpen(false)}
          >
            <X />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {!data.items.length && (
              <p>
                {t(
                  "Your trip updates will appear here.",
                  "การแจ้งเตือนทริปของคุณจะแสดงที่นี่",
                )}
              </p>
            )}
            {data.items.map((n) => (
              <Button
                key={n.id}
                sx={{
                  textAlign: "left",
                  display: "block",
                  background: n.read ? "transparent" : "#edf8f4",
                  p: 2,
                }}
                onClick={async () => {
                  try {
                    await call("read", { id: n.id });
                    setOpen(false);
                    if (n.target === "chat") onChat();
                    else onTrips();
                  } catch {
                    setFeedback("ERROR");
                  }
                }}
              >
                <strong>{n.heading}</strong>
                <br />
                {n.body}
                <br />
                <small>{localTime(n.at, lang)}</small>
              </Button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(new FormData(e.currentTarget));
              }}
            >
              <Stack spacing={2}>
                <TextField
                  select
                  label={t("Booking help", "จัดการการจอง")}
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value);
                    setRef("");
                    setRequested(false);
                    setFeedback("");
                  }}
                >
                  <MenuItem value="recover">
                    {t("Find a booking by email", "ค้นหาการจองผ่านอีเมล")}
                  </MenuItem>
                  <MenuItem value="change" disabled={!data.refs.length}>
                    {t("Verify a new email", "ยืนยันอีเมลใหม่")}
                  </MenuItem>
                  <MenuItem value="resend" disabled={!data.refs.length}>
                    {t("Resend simulated email", "ส่งอีเมลจำลองซ้ำ")}
                  </MenuItem>
                </TextField>
                <TextField
                  required
                  select={mode !== "recover"}
                  disabled={requested}
                  label={t("Booking reference", "เลขจอง")}
                  value={ref}
                  onChange={(e) => setRef(e.target.value)}
                >
                  {mode !== "recover"
                    ? data.refs.map((r) => (
                        <MenuItem key={r} value={r}>
                          {r}
                        </MenuItem>
                      ))
                    : null}
                </TextField>
                {mode !== "resend" && (
                  <TextField
                    required
                    disabled={requested}
                    type="email"
                    label={
                      mode === "change"
                        ? t("New email", "อีเมลใหม่")
                        : t("Email", "อีเมล")
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
                {requested && (
                  <TextField
                    name="code"
                    required
                    label={t("One-time code", "รหัสใช้ครั้งเดียว")}
                  />
                )}
                {feedback && (
                  <Alert
                    severity={
                      ["REQUESTED", "RESENT"].includes(feedback)
                        ? "info"
                        : "error"
                    }
                  >
                    {messages[feedback] ??
                      t(
                        "Check your details and try again.",
                        "ตรวจสอบข้อมูลแล้วลองอีกครั้ง",
                      )}
                  </Alert>
                )}
                <Button disabled={busy} type="submit" variant="contained">
                  {mode === "resend"
                    ? t("Resend", "ส่งซ้ำ")
                    : requested
                      ? t("Verify", "ยืนยัน")
                      : t("Request simulated code", "ขอรหัสผ่านอีเมลจำลอง")}
                </Button>
                {requested && (
                  <Button
                    onClick={() => {
                      setRequested(false);
                      setFeedback("");
                    }}
                  >
                    {t("Start over", "เริ่มใหม่")}
                  </Button>
                )}
              </Stack>
            </form>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}
