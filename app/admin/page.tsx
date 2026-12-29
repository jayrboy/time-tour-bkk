"use client";
import { useCallback, useEffect, useState } from "react";
import {
  Button,
  TextField,
  Snackbar,
  Alert,
  CircularProgress,
} from "@mui/material";
import { Compass, LogOut, Globe, ArrowLeft } from "lucide-react";
import {
  api,
  AdminContext,
  useAdmin,
  useResource,
  type Session,
} from "./client";
import StaffChat from "../chat/StaffChat";
import SettingsPanel from "./SettingsPanel";
import EmailSettings from "./EmailSettings";
import Access from "./Access";
import PasswordField from "./PasswordField";
import DatabaseStatus from "./DatabaseStatus";
import Operations from "./Operations";
import { News, QrGenerator, Deliveries, History, Integrations } from "./Tools";
import type { Notice } from "../server/notifications";
import { localTime } from "../platform";
import "./admin.css";

const pages = [
  ["notifications", "Notifications", "แจ้งเตือน", "all"],
  ["operations", "Bookings & fleet", "การจองและรถ", "admin"],
  ["master-data", "Master data", "ข้อมูลหลัก", "admin"],
  ["tours", "Tour programmes", "โปรแกรมทัวร์", "admin"],
  ["pricing", "Pricing", "ราคาและส่วนลด", "admin"],
  ["inbox", "Staff chat", "แชตเจ้าหน้าที่", "admin staff"],
  ["announcements", "Announcements", "ข่าวภายใน", "admin"],
  ["qr-codes", "Create QR code", "สร้าง QR Code", "admin"],
  ["notifications/templates", "Templates", "แม่แบบข้อความ", "admin"],
  ["notifications/rules", "Reminders", "การแจ้งเตือนทริป", "admin"],
  ["email", "Email settings", "ตั้งค่าการส่งอีเมล", "admin"],
  ["storage", "Database usage", "การใช้งานฐานข้อมูล", "admin"],
  ["notifications/deliveries", "Email log", "ประวัติอีเมล", "admin"],
  ["developer/settings", "Developer settings", "ค่าระบบ", "developer"],
  ["developer/integrations", "Integrations", "การเชื่อมต่อ", "developer"],
  [
    "developer/history",
    "Revision history",
    "ประวัติการแก้ไข",
    "admin developer viewer",
  ],
  ["access", "Access", "สิทธิ์ผู้ใช้", "admin"],
];
function Workspace() {
  const {
    lang,
    session: { user, environment },
    t,
    notify,
  } = useAdmin();
  const [area, setArea] = useState("notifications");
  const allowed = pages.filter(
    (p) => p[3] === "all" || p[3].split(" ").includes(user.role),
  );
  const { data, refresh } = useResource<{ items: Notice[] }>(
    "notices",
    "admin",
    15000,
  );
  const unread = data?.items.filter((n) => !n.read).length || 0;
  useEffect(() => {
    function sync() {
      setArea(
        new URLSearchParams(location.search).get("area") || "notifications",
      );
    }
    const start = setTimeout(sync, 0);
    addEventListener("popstate", sync);
    return () => {
      clearTimeout(start);
      removeEventListener("popstate", sync);
    };
  }, []);
  function go(target: string) {
    history.pushState(null, "", "/admin?area=" + target);
    setArea(target);
  }
  const active = allowed.find((p) => p[0] === area) ?? allowed[0];
  const tab = active[0];
  const panels: Record<string, React.ReactNode> = {
    operations: <Operations />,
    inbox: <StaffChat lang={lang} />,
    announcements: <News />,
    "qr-codes": <QrGenerator />,
    access: <Access />,
    email: <EmailSettings />,
    storage: <DatabaseStatus />,
    "notifications/deliveries": <Deliveries />,
    "developer/integrations": <Integrations />,
    "developer/history": <History />,
    notifications: (
      <>
        {!data ? (
          <CircularProgress />
        ) : !data.items.length ? (
          <p>{t("No notifications yet.", "ยังไม่มีการแจ้งเตือน")}</p>
        ) : (
          data.items.map((n) => (
            <button
              className={"notice " + (n.read ? "" : "unread")}
              key={n.id}
              onClick={async () => {
                try {
                  await api("read", { id: n.id });
                  await refresh();
                  if (n.target) go(n.target);
                } catch (e) {
                  notify(e);
                }
              }}
            >
              <small>
                {n.pinned ? "◆ " : ""}
                {localTime(n.at, lang)}
              </small>
              <b>{n.heading}</b>
              {n.body}
            </button>
          ))
        )}
      </>
    ),
  };
  return (
    <div className="desk">
      <aside>
        {allowed.map((p) => (
          <Button
            key={p[0]}
            onClick={() => go(p[0])}
            variant={tab === p[0] ? "contained" : "text"}
          >
            {p[1 + lang]}
            {p[0] === "notifications" && unread ? " (" + unread + ")" : ""}
          </Button>
        ))}
      </aside>
      <section className="work">
        <small>
          {environment} / {user.id} · {user.role}
        </small>
        <h1>{active[1 + lang]}</h1>
        {panels[tab] ?? <SettingsPanel key={tab} area={tab} />}
      </section>
    </div>
  );
}
export default function Admin() {
  const [loginAttempt, setLoginAttempt] = useState(0);
  const [session, setSession] = useState<Session | null>(),
    [lang, setLang] = useState(0),
    [message, setMessage] = useState("");
  const t = (en: string, th: string) => (lang ? th : en);
  const notify = useCallback((error?: unknown) => {
    const code = error instanceof Error ? error.message : "OK";
    if (code === "LOGIN") {
      setSession(null);
      return;
    }
    setMessage(code);
  }, []);
  const labels: Record<string, string> = {
    OK: t("Saved", "บันทึกแล้ว"),
    CREDENTIALS: t(
      "Check account and password or try later.",
      "ตรวจสอบบัญชีและรหัสผ่าน หรือลองใหม่ภายหลัง",
    ),
    ACCOUNT_EXISTS: t(
      "This username is already in use or was retired.",
      "ชื่อบัญชีนี้ถูกใช้แล้วหรือเคยถูกลบ กรุณาใช้ชื่ออื่น",
    ),
    LIMIT: t("Please wait and try again.", "โปรดรอสักครู่แล้วลองอีกครั้ง"),
    FORBIDDEN: t("Access denied", "ไม่มีสิทธิ์ทำรายการ"),
    STALE: t(
      "A newer revision is active. Reload to compare.",
      "มีรุ่นใหม่ กรุณาโหลดใหม่เพื่อเปรียบเทียบ",
    ),
    UNCHANGED: t("No changes to save", "ยังไม่มีการเปลี่ยนแปลง"),
    UNKNOWN_VARIABLE: t("Unsupported template variable", "ตัวแปรนี้ใช้ในแม่แบบไม่ได้"),
    INVALID_TEMPLATE: t("Invalid template syntax", "รูปแบบแม่แบบไม่ถูกต้อง"),
    CLOSED: t("Departure closed", "รอบนี้ปิดรับแล้ว"),
    QUOTE_EXPIRED: t("Check the price again", "ตรวจสอบราคาใหม่"),
    PRICE_CHANGED: t(
      "Check the fare and departure again",
      "ตรวจสอบราคาและรอบเดินทางอีกครั้ง",
    ),
    CAPACITY: t("Too many passengers for this tour", "จำนวนคนเกินที่ทัวร์นี้รองรับ"),
    SOLD_OUT: t("Vehicle already allocated", "รถถูกจัดสรรแล้ว"),
    INVALID: t("Check the input and retry.", "ตรวจสอบข้อมูลแล้วลองอีกครั้ง"),
  };
  useEffect(() => {
    const langParam = new URLSearchParams(location.search).get("lang");
    const value =
      (langParam ?? localStorage.getItem("adminLocale")) === "th" ? 1 : 0;
    document.documentElement.lang = value ? "th" : "en";
    api<Session>("session")
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setLang(value));
  }, []);
  return (
    <div className="tt-admin">
      <div className="desk-top">
        <span>
          <Compass />
          TimeTourBKK
        </span>
        <a href="/tours">
          <ArrowLeft size={16} />
          {t("Tours", "ทัวร์")}
        </a>
        <Button
          onClick={() => {
            const locale = lang ? "en" : "th";
            localStorage.setItem("adminLocale", locale);
            document.documentElement.lang = locale;
            setLang(1 - lang);
          }}
          startIcon={<Globe size={16} />}
        >
          {lang ? "EN" : "TH"}
        </Button>
        {session && (
          <Button
            onClick={() =>
              api("logout")
                .then(() => setSession(null))
                .catch(notify)
            }
            startIcon={<LogOut size={16} />}
          >
            {t("Sign out", "ออกจากระบบ")}
          </Button>
        )}
      </div>
      {session === undefined ? (
        <CircularProgress />
      ) : session ? (
        <AdminContext.Provider value={{ session, lang, t, notify }}>
          <Workspace />
        </AdminContext.Provider>
      ) : (
        <form
          className="login"
          onSubmit={async (e) => {
            e.preventDefault();
            setLoginAttempt((attempt) => attempt + 1);
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            try {
              await api("login", fields);
              setSession(await api<Session>("session"));
            } catch (e) {
              notify(e);
            }
          }}
        >
          <small>TimeTourBKK</small>
          <h1>{t("Staff sign in", "เข้าสู่ระบบเจ้าหน้าที่")}</h1>
          <TextField
            autoComplete="username"
            required
            name="id"
            label={t("Account", "บัญชี")}
          />
          <PasswordField
            key={loginAttempt}
            t={t}
            login
            required
            label={t("Password", "รหัสผ่าน")}
          />
          <Button type="submit" variant="contained">
            {t("Sign in", "เข้าสู่ระบบ")}
          </Button>
        </form>
      )}
      <Snackbar
        open={!!message}
        onClose={() => setMessage("")}
        autoHideDuration={5500}
      >
        <Alert
          severity={message === "OK" ? "success" : "error"}
          onClose={() => setMessage("")}
        >
          {labels[message] ??
            t("Could not complete this action.", "ทำรายการไม่สำเร็จ")}
        </Alert>
      </Snackbar>
    </div>
  );
}
