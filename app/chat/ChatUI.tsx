import { useEffect, useRef, type ReactNode } from "react";
import { Button, IconButton, TextField } from "@mui/material";
import { Send } from "lucide-react";
import { tr, bangkokTime, money, type Choice } from "../passenger/model";
import type { Message, Room, Status } from "./types";
import styles from "./chat.module.css";

export async function chatRequest<T>(query = "", body?: object): Promise<T> {
  const options = body
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    : {};
  // Reuse the same serialized message id if a response was lost in transit.
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch("/api/chat" + query, {
        ...options,
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw response.status;
      return await response.json();
    } catch (error) {
      if (!body || attempt || typeof error === "number") throw error;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }
}

export function label(status: Status, lang: number) {
  const t = tr(lang);
  return {
    BOT: t("Trip assistant", "ผู้ช่วยวางแผนทริป"),
    WAITING: t("Waiting for a team member", "ส่งคำขอแล้ว กำลังรอเจ้าหน้าที่"),
    OFFLINE: t(
      "Team offline · Leave a message",
      "ไม่มีเจ้าหน้าที่ออนไลน์ ฝากข้อความไว้ได้",
    ),
    HUMAN: t("Team member connected", "เจ้าหน้าที่รับเรื่องแล้ว"),
    CLOSED: t("Conversation closed", "ปิดเรื่องแล้ว"),
  }[status];
}

type Select = (choice: Choice, step: "detail" | "booking") => void;
function Offer({ msg, onSelect }: { msg: Message; onSelect: Select }) {
  if (!msg.reply) return null;
  const { lang, choice, card, tours, departures } = msg.reply;
  const t = tr(lang);
  return (
    <>
      {!!departures?.length && (
        <div className={styles.offer}>
          <b>
            {t("Available departures · Bangkok time", "รอบที่เปิดจอง · เวลาไทย")}
          </b>
          {departures.map((d) => (
            <Button
              size="small"
              key={d.slot}
              onClick={() => onSelect({ ...choice, slot: d.slot }, "detail")}
            >
              {t("Meet ", "นัด ")}
              {d.meetTime} · {d.departureTime}–{d.returnTime}
            </Button>
          ))}
        </div>
      )}
      {card && (
        <div className={styles.offer}>
          {card.discountPercent > 0 && (
            <>
              <div>
                {t("Group subtotal", "รวมค่ารับ")}
                <b>{money(card.subtotal, lang)}</b>
              </div>
              <div>
                {t("Online discount", "ส่วนลดออนไลน์")} ({card.discountPercent}%)
                <b>−{money(card.discountAmount, lang)}</b>
              </div>
            </>
          )}
          <div>
            {t("Total", "ยอดสุทธิ")}
            <b>{money(card.total, lang)}</b>
          </div>
          <span>
            {t("Checked at ", "ตรวจเมื่อ ")}
            {bangkokTime(card.checkedAt, lang)} · {t("Bangkok time", "เวลาไทย")}
          </span>
          <Button
            variant="contained"
            fullWidth
            onClick={() => onSelect(choice, "booking")}
          >
            {t("Review booking", "ตรวจสอบก่อนจอง")}
          </Button>
          <span>
            {t(
              "We’ll recheck the price and availability. No car is held.",
              "ระบบจะตรวจราคาและที่ว่างอีกครั้ง ยังไม่มีการกันรถ",
            )}
          </span>
        </div>
      )}
      {tours?.map((tour) => (
        <Button
          size="small"
          key={tour.trip}
          onClick={() => onSelect({ ...choice, trip: tour.trip }, "detail")}
        >
          {tour.name}
        </Button>
      ))}
    </>
  );
}

export function Thread({
  room,
  lang,
  staff = false,
  onSelect,
  children,
}: {
  room: Room | null;
  lang: number;
  staff?: boolean;
  onSelect?: Select;
  children?: ReactNode;
}) {
  const t = tr(lang);
  const log = useRef<HTMLDivElement>(null);
  const last = room?.messages.at(-1)?.id;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [last, room?.id]);
  return (
    <div
      className={styles.log}
      ref={log}
      role="log"
      aria-live="polite"
      aria-label={t("Conversation", "บทสนทนา")}
    >
      {children}
      {room?.messages.map((msg) => {
        const mine = staff ? msg.by === "staff" : msg.by === "guest";
        return (
          <div key={msg.id} className={mine ? styles.mine : styles.bubble}>
            <div className={styles.meta}>
              {msg.by === "AI"
                ? t("TimeTourBKK · Assistant", "TimeTourBKK · ผู้ช่วย")
                : msg.by === "staff"
                  ? t("Staff · ", "เจ้าหน้าที่ · ") + msg.name
                  : staff
                    ? t("Guest", "ผู้โดยสาร")
                    : t("You", "คุณ")}
              {" · "}
              <time dateTime={msg.time}>{bangkokTime(msg.time, lang)}</time>
              {mine && t(" · Sent", " · ส่งแล้ว")}
            </div>
            <div className={styles.copy}>{msg.text}</div>
            {onSelect && <Offer msg={msg} onSelect={onSelect} />}
          </div>
        );
      })}
    </div>
  );
}

export function Composer({
  lang,
  text,
  setText,
  busy,
  send,
}: {
  lang: number;
  text: string;
  setText: (v: string) => void;
  busy: boolean;
  send: () => void;
}) {
  const t = tr(lang);
  return (
    <form
      className={styles.compose}
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() && !busy) send();
      }}
    >
      <TextField
        size="small"
        hiddenLabel
        required
        fullWidth
        multiline
        maxRows={3}
        value={text}
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("Write a message…", "พิมพ์ข้อความ…")}
        slotProps={{
          htmlInput: { maxLength: 1000, "aria-label": t("Message", "ข้อความ") },
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!busy && text.trim()) send();
          }
        }}
      />
      <IconButton
        type="submit"
        color="primary"
        disabled={busy || !text.trim()}
        aria-label={busy ? t("Sending", "กำลังส่ง") : t("Send", "ส่งข้อความ")}
      >
        <Send size={21} />
      </IconButton>
    </form>
  );
}
