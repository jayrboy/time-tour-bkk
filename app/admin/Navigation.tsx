import { useEffect, useRef, useState } from "react";
import { Button } from "@mui/material";
import {
  Bell,
  BellRing,
  ClipboardList,
  CalendarCheck,
  ChevronDown,
  Database,
  FileClock,
  FileText,
  History,
  ListTree,
  Mail,
  Map,
  Megaphone,
  Menu,
  MessagesSquare,
  Plug,
  QrCode,
  Route,
  Settings,
  ShieldCheck,
  Tags,
  Users,
  type LucideIcon,
} from "lucide-react";
import { roles, type Role } from "../platform";
import { useAdmin } from "./client";

function page(
  id: string,
  en: string,
  th: string,
  icon: LucideIcon,
  allowed: readonly Role[] = ["admin"],
) {
  return { id, label: [en, th], icon, allowed };
}

const sections = [
  {
    label: ["Daily work", "งานประจำวัน"],
    pages: [
      page("notifications", "Notifications", "แจ้งเตือน", Bell, roles),
      page("workflow", "Workflow", "ขั้นตอนการทำงาน", ListTree),
      page("inbox", "Staff chat", "แชตเจ้าหน้าที่", MessagesSquare, [
        "admin",
        "staff",
      ]),
      page("announcements", "Announcements", "ข่าวภายใน", Megaphone),
    ],
  },
  {
    label: ["Bookings & customers", "ลูกค้าและการจอง"],
    pages: [
      page("operations", "Bookings & fleet", "การจองและรถ", CalendarCheck),
      page("customers", "Customers", "ลูกค้า", Users),
    ],
  },
  {
    label: ["Tours & pricing", "ทัวร์และราคา"],
    pages: [
      page("tours", "Tour programmes", "โปรแกรมทัวร์", Map),
      page("pricing", "Pricing", "ราคาและส่วนลด", Tags),
      page("master-data", "Master data", "ข้อมูลหลัก", Route),
      page("qr-codes", "Create QR code", "สร้าง QR Code", QrCode),
    ],
  },
  {
    label: ["Communication", "การสื่อสาร"],
    pages: [
      page("notifications/templates", "Templates", "แม่แบบข้อความ", FileText),
      page("notifications/rules", "Reminders", "การแจ้งเตือนทริป", BellRing),
      page("email", "Email settings", "ตั้งค่าการส่งอีเมล", Mail),
      page("notifications/deliveries", "Email log", "ประวัติอีเมล", FileClock),
    ],
  },
  {
    label: ["System & access", "ระบบและสิทธิ์ผู้ใช้"],
    pages: [
      page("access", "Access", "สิทธิ์ผู้ใช้", ShieldCheck),
      page("storage", "Database usage", "การใช้งานฐานข้อมูล", Database),
      page("audit", "Audit log", "บันทึกกิจกรรม", ClipboardList),
      page("developer/settings", "Developer settings", "ค่าระบบ", Settings, [
        "developer",
      ]),
      page("developer/integrations", "Integrations", "การเชื่อมต่อ", Plug, [
        "developer",
      ]),
      page("developer/history", "Revision history", "ประวัติการแก้ไข", History, [
        "admin",
        "developer",
        "viewer",
      ]),
    ],
  },
];

export function menuFor(role: Role) {
  return sections
    .map(({ label, pages }) => ({
      label,
      pages: pages.filter((item) => item.allowed.includes(role)),
    }))
    .filter((group) => group.pages.length);
}

export default function Navigation({
  groups,
  tab,
  unread,
  go,
}: {
  groups: ReturnType<typeof menuFor>;
  tab: string;
  unread: number;
  go: (target: string) => void;
}) {
  const { lang, t } = useAdmin();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, [tab, open]);
  const title = t("Admin menu", "เมนูแอดมิน");
  return (
    <aside
      className="admin-navigation"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <Button
        className="admin-menu-toggle"
        ref={toggle}
        variant="outlined"
        aria-controls="admin-menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        startIcon={<Menu size={18} />}
        endIcon={<ChevronDown size={18} />}
      >
        {title}
      </Button>
      <nav id="admin-menu" aria-label={title} className={open ? "is-open" : ""}>
        {groups.map((group) => (
          <section key={group.label[0]}>
            <h2>{group.label[lang]}</h2>
            {group.pages.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                ref={tab === id ? current : undefined}
                onClick={() => {
                  setOpen(false);
                  if (open) toggle.current?.focus();
                  go(id);
                }}
                startIcon={<Icon size={17} />}
                aria-current={tab === id ? "page" : undefined}
                variant={tab === id ? "contained" : "text"}
              >
                {label[lang]}
                {id === "notifications" && unread > 0 && (
                  <span className="admin-unread">{unread}</span>
                )}
              </Button>
            ))}
          </section>
        ))}
      </nav>
    </aside>
  );
}
