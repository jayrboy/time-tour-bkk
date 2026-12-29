"use client";
import { useEffect, useEffectEvent, useState } from "react";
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

async function call(
  lang: number,
  action: string,
  payload: object = {},
  signal?: AbortSignal,
) {
  const result = await fetch("/api/notifications", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, lang, ...payload }),
    signal,
  });
  const response = await result.json();
  if (!result.ok) throw Error(response.error);
  return response;
}

type Feed = { key: string; items: Notice[]; failed?: boolean };

// Only a successful booking or the authenticated "My trips" response starts
// notification requests. Keep booking details in memory, never browser storage.
export function useBookingNotices(
  lang: number,
  refs: string[],
  onAccessChanged: (currentRefs: string[]) => void,
) {
  const key = refs.join("|");
  const [feed, setFeed] = useState<Feed>();
  const changed = useEffectEvent(onAccessChanged);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    const expected = new Set(key.split("|"));
    let busy = false;
    async function load() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const { items, refs }: { items: Notice[]; refs: string[] } = await call(
          lang,
          "list",
          {},
          signal,
        );
        if (signal.aborted) return;
        if (
          refs.length !== expected.size ||
          refs.some((ref) => !expected.has(ref))
        ) {
          setFeed(undefined);
          changed(refs);
          return;
        }
        setFeed({
          key,
          items: items.filter(
            (n) => n.target === "chat" || (!!n.ref && expected.has(n.ref)),
          ),
        });
      } catch (error) {
        if (signal.aborted) return;
        if ((error as Error).message === "SESSION") changed([]);
        setFeed({ key, items: [], failed: true });
      } finally {
        busy = false;
      }
    }
    // Allow Strict Mode's setup/cleanup pass to finish before starting a request.
    const start = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      window.clearTimeout(start);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [key, lang]);

  async function read(n: Notice) {
    if (n.read) return;
    try {
      await call(lang, "read", { id: n.id });
    } catch (error) {
      if ((error as Error).message === "SESSION") onAccessChanged([]);
      throw error;
    }
    setFeed((old) =>
      old?.key === key
        ? {
            ...old,
            items: old.items.map((item) =>
              item.id === n.id ? { ...item, read: true } : item,
            ),
          }
        : old,
    );
  }
  return { feed: feed?.key === key ? feed : undefined, read };
}

type InboxProps = ReturnType<typeof useBookingNotices> & {
  lang: number;
  onBooking: (ref: string) => void;
  onChat: () => void;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
};
export default function Inbox({
  lang,
  feed,
  read,
  onBooking,
  onChat,
  open,
  onOpen,
  onClose,
}: InboxProps) {
  const t = (en: string, th: string) => (lang ? th : en);
  const label = t("Notifications", "การแจ้งเตือน");
  const [failed, setFailed] = useState(false);
  const items = feed?.items ?? [];
  return (
    <>
      <IconButton aria-label={label} color="inherit" onClick={onOpen}>
        <Badge color="error" badgeContent={items.filter((n) => !n.read).length}>
          <Bell size={20} />
        </Badge>
      </IconButton>
      <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle>
          {label}
          <IconButton
            aria-label={t("Close", "ปิด")}
            sx={{ float: "right" }}
            onClick={onClose}
          >
            <X />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {failed || feed?.failed ? (
              <Alert severity="warning">
                {t(
                  "Could not update notifications. Try again later.",
                  "อัปเดตการแจ้งเตือนไม่ได้ โปรดลองใหม่ภายหลัง",
                )}
              </Alert>
            ) : (
              !items.length && (
                <p>
                  {feed
                    ? t(
                        "Your trip updates will appear here.",
                        "การแจ้งเตือนทริปของคุณจะแสดงที่นี่",
                      )
                    : t("Loading trip updates…", "กำลังโหลดการแจ้งเตือน…")}
                </p>
              )
            )}
            {items.map((n) => (
              <Button
                key={n.id}
                sx={{
                  textAlign: "left",
                  display: "block",
                  background: n.read ? "transparent" : "#edf8f4",
                  p: 2,
                  overflowWrap: "anywhere",
                }}
                onClick={async () => {
                  setFailed(false);
                  try {
                    await read(n);
                    onClose();
                    if (n.target === "chat") onChat();
                    else if (n.ref) onBooking(n.ref);
                  } catch {
                    setFailed(true);
                  }
                }}
              >
                <strong>{n.heading}</strong>
                <br />
                {n.body}
                <br />
                <small>
                  {n.ref &&
                  !n.heading.includes(n.ref) &&
                  !n.body.includes(n.ref)
                    ? n.ref + " · "
                    : ""}
                  {localTime(n.at, lang)}
                </small>
              </Button>
            ))}
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Email verification is only needed when recovering a booking or changing
// the email address. Keep those controls separate from the notifications.
export function BookingHelp({
  lang,
  refs,
  onTrips,
  emailLive,
  emailUnavailable,
}: {
  lang: number;
  refs: string[];
  onTrips: () => void;
  emailLive?: boolean;
  emailUnavailable?: boolean;
}) {
  const t = (en: string, th: string) => (lang ? th : en);
  const [mode, setMode] = useState("recover"),
    [ref, setRef] = useState(""),
    [email, setEmail] = useState(""),
    [requested, setRequested] = useState(false),
    [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(form: FormData) {
    setBusy(true);
    setFeedback("");
    try {
      const action =
        mode === "resend" ? "resend" : requested ? "verify" : "request";
      await call(lang, action, {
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
  const messages: Record<string, string> = {
    UNAVAILABLE: t(
      "Email is unavailable. Please contact the team.",
      "ยังส่งอีเมลไม่ได้ กรุณาติดต่อเจ้าหน้าที่",
    ),
    REQUESTED: emailLive
      ? t(
          "If the details match, check your email for a code valid for 10 minutes.",
          "หากข้อมูลตรงกัน โปรดตรวจรหัสในอีเมล รหัสมีอายุ 10 นาที",
        )
      : t(
          "If the details match, a code is available for 10 minutes in the simulated mailbox. No email is sent.",
          "หากข้อมูลตรงกัน รหัสในกล่องอีเมลจำลองจะใช้ได้ 10 นาที ระบบไม่ส่งอีเมลจริง",
        ),
    RESENT: emailLive
      ? t("Resend requested. Check your email.", "รับคำขอส่งซ้ำแล้ว โปรดตรวจอีเมล")
      : t("A simulated email was queued.", "สร้างอีเมลจำลองใหม่แล้ว"),
    CODE: t("Incorrect or expired code", "รหัสไม่ถูกต้องหรือหมดอายุ"),
    LIMIT: t(
      "Too many attempts. Try again later.",
      "ลองหลายครั้งเกินไป กรุณารอสักครู่",
    ),
  };
  return (
    <details open={!refs.length}>
      <summary style={{ cursor: "pointer", margin: "16px 0", fontWeight: 600 }}>
        {refs.length
          ? t("Manage booking email", "จัดการอีเมลการจอง")
          : t("Find a booking by email", "ค้นหาการจองผ่านอีเมล")}
      </summary>
      {emailUnavailable ? (
        <Alert severity="info">{messages.UNAVAILABLE}</Alert>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(new FormData(e.currentTarget));
          }}
        >
          <Stack spacing={2}>
            {refs.length > 0 && (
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
                <MenuItem value="change">
                  {t("Verify a new email", "ยืนยันอีเมลใหม่")}
                </MenuItem>
                <MenuItem value="resend">
                  {emailLive
                    ? t("Resend email", "ส่งอีเมลอีกครั้ง")
                    : t("Resend simulated email", "ส่งอีเมลจำลองซ้ำ")}
                </MenuItem>
              </TextField>
            )}
            <TextField
              required
              select={mode !== "recover"}
              disabled={requested}
              label={t("Booking reference", "เลขจอง")}
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            >
              {mode !== "recover"
                ? refs.map((r) => (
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
                  ["REQUESTED", "RESENT"].includes(feedback) ? "info" : "error"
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
                  : emailLive
                    ? t("Email me a code", "ขอรหัสทางอีเมล")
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
      )}
    </details>
  );
}
