"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  FormControlLabel,
  IconButton,
} from "@mui/material";
import { Headset, MessageCircle, X } from "lucide-react";
import { tr, calendarDate, rowTimes, type Tour } from "../passenger/model";
import { defaultPickups, pickupIdFor, type Pickup } from "../master-data";
import { trips } from "../trips";
import { localTime } from "../platform";
import { chatRequest, Composer, label, Thread } from "./ChatUI";
import type { Choice, Snapshot } from "./types";
import styles from "./chat.module.css";

type Props = Choice & {
  lang: number;
  open: boolean;
  tours?: Tour[];
  pickups?: Pickup[];
  bookingKey?: string;
  onLanguage: () => void;
  onClose: () => void;
  onSelect: (choice: Choice, step: "detail" | "booking") => void;
  onUnread?: (unread: boolean) => void;
};

export default function PassengerChat(props: Props) {
  const {
    open,
    lang,
    onClose,
    onLanguage,
    onSelect,
    onUnread,
    bookingKey,
    pickups = defaultPickups,
  } = props;
  // Never include the free-form hotel address in a chat or handoff.
  const { trip, date, count, children, extra, pickupId, days, planId, slot } =
    props;
  const pageChoice = {
    trip,
    date,
    count,
    children,
    extra,
    pickupId,
    days,
    planId,
    slot,
  };
  const pageKey = JSON.stringify(pageChoice);
  const t = tr(lang);
  const [data, setData] = useState<Snapshot | null>(null);
  const [compose, setCompose] = useState("");
  const [busy, setBusy] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [share, setShare] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [selection, setSelection] = useState<{
    source: string;
    choice: Choice;
  }>();
  const failed = useRef<{ text: string; key: string; room: string } | null>(
    null,
  );
  const room = data?.room ?? null;
  const bot = room?.status === "BOT";
  const current = selection?.source === pageKey ? selection.choice : pageChoice;
  const revision = useRef(0);
  const polling = useRef(0);

  const poll = useEffectEvent(async () => {
    const request = revision.current;
    const sequence = ++polling.current;
    try {
      if (!open) {
        if (onUnread) {
          const info = await chatRequest<{ unread?: boolean }>("?peek=1");
          if (request === revision.current) onUnread(!!info.unread);
        }
        return;
      }
      const after = room?.messages.at(-1)?.id;
      const query = after ? "?after=" + encodeURIComponent(after) : "";
      let result = await chatRequest<Snapshot & { after?: string }>(
        query,
      ).catch(async (error) => {
        if (error !== 401) throw error;
        // First visit via QR can precede the guest cookie from the initial trip list.
        await new Promise((resolve) => setTimeout(resolve, 600));
        return chatRequest<Snapshot & { after?: string }>(query);
      });
      if (request !== revision.current || sequence !== polling.current) return;
      if (
        result.after &&
        result.after === after &&
        result.room &&
        room?.id === result.room.id
      )
        result.room.messages = [
          ...room.messages,
          ...result.room.messages,
        ].slice(-300);
      if (!result.room && result.chat)
        result = await chatRequest("", { op: "start", lang });
      if (request !== revision.current || sequence !== polling.current) return;
      setData(result);
      setOffline(false);
      if (result.room?.unread && !document.hidden) {
        await chatRequest("", {
          op: "read",
          room: result.room.id,
          version: result.room.version,
        });
        onUnread?.(false);
      }
    } catch {
      if (request === revision.current && sequence === polling.current && open)
        setOffline(true);
    }
  });

  useEffect(() => {
    const generation = revision;
    const refresh = () => {
      if (!document.hidden) void poll();
    };
    refresh();
    const timer = window.setInterval(refresh, open ? 3500 : 20_000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [open]);

  async function act(op: "send" | "handoff" | "resume" | "start", raw = "") {
    if (!room || joining || (busy && op !== "handoff")) return;
    const request = ++revision.current;
    const previous = failed.current;
    const key =
      op === "send" && previous?.text === raw && previous.room === room.id
        ? previous.key
        : crypto.randomUUID();
    const base = { op, room: room.id, key };
    const body =
      op === "start"
        ? { op, lang, previous: room.id }
        : op === "handoff"
          ? { ...base, share, lang, choice: current }
          : op === "send"
            ? {
                ...base,
                text: raw,
                lang,
                choice: current,
                bookingKey: bookingKey || undefined,
                mode: bot ? "BOT" : "SUPPORT",
              }
            : base;
    setError("");
    if (op === "handoff") setJoining(true);
    else setBusy(true);
    try {
      const next = await chatRequest<Snapshot>("", body);
      if (request !== revision.current || !next.room) return;
      revision.current++;
      setData(next);
      setOffline(false);
      setShare(false);
      setTransfer(false);
      failed.current = null;
      if (op === "send") {
        setCompose("");
        const reply = next.room.messages.at(-1)?.reply;
        if (reply) {
          setSelection({ source: pageKey, choice: reply.choice });
          if (reply.handoff) setTransfer(true);
        }
      } else if (op === "start") {
        setSelection(undefined);
        setCompose("");
      }
    } catch (err) {
      if (request !== revision.current) return;
      if (op === "send") failed.current = { text: raw, key, room: room.id };
      setError(
        err === 409
          ? t(
              "The conversation changed. Check the latest messages before retrying.",
              "ห้องมีการเปลี่ยนแปลง โปรดตรวจข้อความล่าสุดก่อนลองใหม่",
            )
          : t(
              "Couldn’t send. Try again or open the tour.",
              "ส่งไม่ได้ โปรดลองใหม่หรือเปิดหน้าทัวร์",
            ),
      );
    } finally {
      if (op === "handoff") setJoining(false);
      else setBusy(false);
    }
  }

  const tour = props.tours?.[current.trip];
  const name = (tour ?? trips[current.trip])?.name[lang];
  const point = pickups.find((p) => p.active && p.id === pickupIdFor(current));
  const plan = tour?.plans?.find((p) => p.id === current.planId);
  const tripDays = current.days ?? tour?.minDays ?? 1;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="tt-chat-title"
      slotProps={{ paper: { className: styles.dialog } }}
    >
      <div className={styles.header}>
        <MessageCircle size={23} />
        <div className={styles.title}>
          <b id="tt-chat-title">TimeTourBKK</b>
          <span>
            {room
              ? bot && !data?.ai
                ? t("Automatic replies are off", "ปิดการตอบอัตโนมัติอยู่")
                : label(room.status, lang)
              : t("Trip support", "ช่วยวางแผนทริป")}
          </span>
        </div>
        <Button size="small" onClick={onLanguage}>
          {lang ? "EN" : "TH"}
        </Button>
        <IconButton onClick={onClose} aria-label={t("Close chat", "ปิดแชต")}>
          <X size={21} />
        </IconButton>
      </div>
      {offline && (
        <Alert severity="warning">
          {t(
            "Reconnecting… You can still use tour details.",
            "กำลังเชื่อมต่อใหม่ ยังดูหน้าทัวร์ได้",
          )}
        </Alert>
      )}
      {data && !data.chat ? (
        <Alert severity="info">
          {t(
            "Chat is off. Open a tour to check prices or book.",
            "ปิดแชตอยู่ ดูราคาและจองได้จากหน้าทัวร์",
          )}
        </Alert>
      ) : (
        <>
          <Thread room={room} lang={lang} onSelect={onSelect}>
            {bot && data?.ai && room?.messages.length === 0 && (
              <div className={styles.welcome}>
                <b>Where would you like to go?</b>
                <p>
                  I reply in English. Ask me about routes or prices in English
                  or Thai. Enter contact details only on the booking form.
                </p>
                <div className={styles.chips}>
                  {[
                    t("Find tours", "ค้นหาทัวร์"),
                    t("Show itinerary", "ดูโปรแกรม"),
                    t("Check private car price", "เช็กราคารถเหมา"),
                  ].map((s) => (
                    <Button
                      size="small"
                      variant="outlined"
                      key={s}
                      disabled={busy}
                      onClick={() => act("send", s)}
                    >
                      {s}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {!room && !offline && t("Opening chat…", "กำลังเปิดแชต…")}
          </Thread>
          {room && !bot && room.status !== "CLOSED" && (
            <div className={styles.info}>
              {room.status === "HUMAN"
                ? t("Assigned to ", "ผู้รับเรื่อง ") + room.assignee
                : t(
                    "Daily 08:00–20:00 Bangkok time. We’ll notify you here when the team replies.",
                    "ทุกวัน 08:00–20:00 น. เวลาไทย จะแจ้งที่นี่เมื่อเจ้าหน้าที่ตอบ",
                  )}
            </div>
          )}
          {room?.status === "CLOSED" && (
            <div className={styles.info}>
              {t("Closed ", "ปิดเมื่อ ")}
              {localTime(room.updatedAt, lang)}
            </div>
          )}
          {error && (
            <Alert severity="warning" onClose={() => setError("")}>
              {error}
            </Alert>
          )}
          {bot && transfer && (
            <div className={styles.consent}>
              <b>
                {t(
                  "Share these trip details with support?",
                  "ส่งรายละเอียดทริปนี้ให้เจ้าหน้าที่หรือไม่",
                )}
              </b>
              <p>
                {name} {plan?.name[lang]} · {calendarDate(current.date, lang)} ·{" "}
                {rowTimes(current.slot, tour).departureTime} · {tripDays}
                {t(tripDays === 1 ? " day" : " days", " วัน")} · {current.count}
                {t(current.count === 1 ? " guest" : " guests", " คน")} ·{" "}
                {point?.name[lang] ??
                  t("Choose a pickup point", "โปรดเลือกจุดรับ")}{" "}
                · {lang ? "TH" : "EN"}
              </p>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={share}
                    onChange={(e) => setShare(e.target.checked)}
                  />
                }
                label={t(
                  "Include this conversation with the assistant",
                  "แชร์ประวัติการสนทนากับผู้ช่วยครั้งนี้ด้วย",
                )}
              />
              <div className={styles.chips}>
                <Button
                  variant="contained"
                  disabled={joining || !point}
                  onClick={() => act("handoff")}
                >
                  {t("Join queue", "ยืนยันเข้าคิว")}
                </Button>
                <Button
                  onClick={() => {
                    setTransfer(false);
                    setShare(false);
                  }}
                >
                  {t("Cancel", "ยกเลิก")}
                </Button>
              </div>
            </div>
          )}
          {room &&
            room.status !== "CLOSED" &&
            (!bot || data?.ai) &&
            (!bot || !transfer) && (
              <Composer
                lang={lang}
                text={compose}
                setText={setCompose}
                busy={busy}
                send={() => act("send", compose)}
              />
            )}
          {busy && (
            <div className={styles.info} role="status">
              {t("Sending…", "กำลังส่ง…")}
            </div>
          )}
        </>
      )}
      <div className={styles.actions}>
        {room && bot && !transfer && (
          <Button
            size="small"
            startIcon={<Headset size={16} />}
            onClick={() => setTransfer(true)}
          >
            {t("Talk to a team member", "ติดต่อเจ้าหน้าที่")}
          </Button>
        )}
        {room &&
          !bot &&
          room.status !== "CLOSED" &&
          (data?.ai || room.status !== "HUMAN") && (
            <Button size="small" onClick={() => act("resume")}>
              {data?.ai
                ? t("Return to assistant", "กลับไปคุยกับผู้ช่วย")
                : t("Leave queue", "ออกจากคิว")}
            </Button>
          )}
        {room?.status === "CLOSED" && (
          <Button size="small" onClick={() => act("start")}>
            {t("Start new chat", "เริ่มเรื่องใหม่")}
          </Button>
        )}
        <Button size="small" onClick={() => onSelect(current, "detail")}>
          {t("Tour details", "ดูโปรแกรม")}
        </Button>
      </div>
    </Dialog>
  );
}
