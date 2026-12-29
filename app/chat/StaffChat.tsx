"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  CircularProgress,
  MenuItem,
  TextField,
} from "@mui/material";
import { Inbox, MessagesSquare } from "lucide-react";
import { tr } from "../passenger/model";
import { localTime } from "../platform";
import { chatRequest, Composer, label, Thread } from "./ChatUI";
import type { Queue, Team } from "./types";
import styles from "./chat.module.css";

export default function StaffChat({ lang }: { lang: number }) {
  const t = tr(lang);
  const [data, setData] = useState<Queue>();
  const [selected, setSelected] = useState("");
  const [filter, setFilter] = useState("all");
  const [team, setTeam] = useState("all");
  const [text, setText] = useState("");
  const [transfer, setTransfer] = useState(false);
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState<Team>("supervisor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const tick = useRef(0);
  const retry = useRef<{ signature: string; key: string } | null>(null);
  const refresh = useCallback(async () => {
    const id = ++tick.current;
    try {
      const latest = await chatRequest<Queue>(
        "?staff=1&room=" + encodeURIComponent(selected),
      );
      if (id === tick.current) {
        setData(latest);
        setFailed(false);
      }
    } catch {
      if (id === tick.current) {
        setFailed(true);
        setData(undefined);
      }
    }
  }, [selected]);

  useEffect(() => {
    const generation = tick;
    const check = () => {
      if (!document.hidden) void refresh();
    };
    const first = window.setTimeout(check, 0);
    const timer = window.setInterval(check, 4500);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      generation.current++;
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [refresh]);

  const rooms = (data?.rooms ?? []).filter(
    (r) =>
      (filter === "all" ||
        (filter === "mine" ? r.mine : filter === r.status)) &&
      (team === "all" || r.team === team),
  );
  const room = rooms.find((r) => r.id === selected);
  const teamName = (team: string) =>
    team === "supervisor"
      ? t("Supervisor", "หัวหน้าทีม")
      : t("Tour support", "ทีมทัวร์");
  function select(id: string) {
    setSelected(id);
    setText("");
    setTransfer(false);
    setReason("");
    setError("");
  }

  async function action(op: "claim" | "reply" | "close" | "transfer") {
    if (!room || busy) return;
    const content =
      op === "reply"
        ? { text }
        : op === "transfer"
          ? { team: target, reason }
          : {};
    const signature = JSON.stringify([room.id, op, content]);
    const key =
      retry.current?.signature === signature
        ? retry.current.key
        : crypto.randomUUID();
    retry.current = { signature, key };
    setBusy(true);
    setError("");
    try {
      await chatRequest("", {
        op,
        room: room.id,
        key,
        version: room.version,
        ...content,
      });
      retry.current = null;
      if (op === "reply") setText("");
      if (op === "close" || op === "transfer") select("");
    } catch (err) {
      setError(
        err === 409
          ? t(
              "This room changed or was already claimed. Check the queue.",
              "ห้องมีการเปลี่ยนแปลงหรือมีผู้รับงานแล้ว โปรดตรวจคิว",
            )
          : t(
              "Action failed. Check your connection and permissions.",
              "ดำเนินการไม่ได้ ตรวจสอบการเชื่อมต่อและสิทธิ์",
            ),
      );
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  if (failed)
    return (
      <Alert severity="warning">
        {t(
          "Can’t load the inbox. Check your sign-in and network.",
          "เปิดกล่องข้อความไม่ได้ ตรวจสอบการเข้าสู่ระบบและเครือข่าย",
        )}
      </Alert>
    );
  if (!data)
    return <CircularProgress aria-label={t("Loading queue", "กำลังโหลดคิว")} />;
  if (!data.chat)
    return <Alert severity="info">{t("Chat is off.", "ปิดแชตอยู่")}</Alert>;
  const teams = (["tour-support", "supervisor"] as const).map((id) => (
    <MenuItem key={id} value={id}>
      {teamName(id)}
    </MenuItem>
  ));
  return (
    <div className={styles.staff}>
      {error && (
        <Alert severity="warning" onClose={() => setError("")}>
          {error}
        </Alert>
      )}
      <div className={styles.filters}>
        <TextField
          select
          label={t("Status", "สถานะ")}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            select("");
          }}
        >
          <MenuItem value="all">
            {t("All active chats", "ทุกห้องที่เปิดอยู่")}
          </MenuItem>
          <MenuItem value="mine">{t("Assigned to me", "งานของฉัน")}</MenuItem>
          <MenuItem value="WAITING">
            {t("Waiting for staff", "รอเจ้าหน้าที่")}
          </MenuItem>
          <MenuItem value="OFFLINE">
            {t("Offline messages", "ข้อความฝากไว้")}
          </MenuItem>
          <MenuItem value="HUMAN">{t("In progress", "รับเรื่องแล้ว")}</MenuItem>
        </TextField>
        {data.admin && (
          <TextField
            select
            label={t("Team", "ทีม")}
            value={team}
            onChange={(e) => {
              setTeam(e.target.value);
              select("");
            }}
          >
            <MenuItem value="all">{t("All teams", "ทุกทีม")}</MenuItem>
            {teams}
          </TextField>
        )}
      </div>
      <div className={styles.inbox}>
        {rooms.length > 0 && (
          <div className={styles.queue}>
            {rooms.map((r) => (
              <button
                type="button"
                key={r.id}
                disabled={busy}
                aria-pressed={selected === r.id}
                onClick={() => select(r.id)}
              >
                <b>
                  #{r.id.slice(0, 6)} · {r.lang ? "TH" : "EN"} ·{" "}
                  {teamName(r.team)}
                </b>
                <span>
                  {r.mine
                    ? t("Assigned to me", "งานของฉัน")
                    : label(r.status, lang)}
                </span>
                <span>{localTime(r.queuedAt ?? r.updatedAt, lang)}</span>
                {r.escalated && (
                  <b className={styles.warning}>
                    {t("Waiting over 5 min", "รอเกิน 5 นาที")}
                  </b>
                )}
              </button>
            ))}
          </div>
        )}
        {room ? (
          <div className={styles.pane}>
            <div className={styles.info}>
              <b>
                #{room.id.slice(0, 6)} · {room.lang ? "TH" : "EN"} ·{" "}
                {room.assignee || teamName(room.team)}
              </b>
              <div>{room.context}</div>
              {room.transferReason && (
                <div>
                  {t("Transfer reason · ", "เหตุผลส่งต่อ · ")}
                  {room.transferReason}
                </div>
              )}
            </div>
            <Thread staff room={room} lang={lang}>
              {!room.messages.length &&
                t("No shared messages yet.", "ยังไม่มีข้อความที่แชร์")}
            </Thread>
            {room.status !== "HUMAN" ? (
              <Button
                variant="contained"
                disabled={busy}
                onClick={() => action("claim")}
              >
                {t("Claim conversation", "รับเรื่อง")}
              </Button>
            ) : (
              <>
                {room.mine && !transfer && (
                  <Composer
                    lang={lang}
                    text={text}
                    setText={setText}
                    busy={busy}
                    send={() => action("reply")}
                  />
                )}
                {transfer && (
                  <div className={styles.transfer}>
                    <TextField
                      select
                      required
                      label={t("Destination team", "ทีมปลายทาง")}
                      value={target}
                      onChange={(e) => setTarget(e.target.value as Team)}
                    >
                      {teams}
                    </TextField>
                    <TextField
                      required
                      value={reason}
                      slotProps={{ htmlInput: { maxLength: 240 } }}
                      label={t("Transfer reason", "เหตุผลส่งต่อ")}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <Button
                      variant="contained"
                      disabled={!reason.trim() || busy}
                      onClick={() => action("transfer")}
                    >
                      {t("Confirm transfer", "ยืนยันส่งต่อ")}
                    </Button>
                  </div>
                )}
                <div className={styles.actions}>
                  {(room.mine || data.admin) && (
                    <Button
                      size="small"
                      disabled={busy}
                      onClick={() => setTransfer(!transfer)}
                    >
                      {transfer ? t("Cancel", "ยกเลิก") : t("Transfer", "ส่งต่อ")}
                    </Button>
                  )}
                  {room.mine && !transfer && (
                    <Button
                      size="small"
                      disabled={busy}
                      onClick={() => action("close")}
                    >
                      {t("Close conversation", "ปิดเรื่อง")}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        ) : rooms.length ? (
          <div className={styles.placeholder}>
            <MessagesSquare size={32} aria-hidden="true" />
            {t(
              "Select a conversation to read the shared messages.",
              "เลือกห้องเพื่ออ่านข้อความที่ผู้โดยสารแชร์",
            )}
          </div>
        ) : (
          <div className={styles.placeholder} role="status">
            <Inbox size={34} aria-hidden="true" />
            <b>
              {data.rooms.length
                ? t("No matching chats", "ไม่พบห้องที่ตรงกับตัวกรอง")
                : t("The queue is empty.", "ไม่มีห้องในคิว")}
            </b>
            <p>
              {data.rooms.length
                ? t("Try changing the filters.", "ลองเปลี่ยนตัวกรองเพื่อดูห้องอื่น")
                : t(
                    "New conversations will appear here.",
                    "เมื่อมีผู้โดยสารติดต่อเข้ามา ห้องแชตจะแสดงที่นี่",
                  )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
