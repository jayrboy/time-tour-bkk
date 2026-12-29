import { useState } from "react";
import { Button, IconButton, Popover } from "@mui/material";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Phone,
  UsersRound,
} from "lucide-react";
import { calendarDate, tr, type Choice, type Config } from "./model";

export function ContactPhones({
  config,
  lang,
}: {
  config: Config;
  lang: number;
}) {
  const numbers = [
    ...new Set(
      [config.contactPhone, config.contactPhone2].filter(
        (s): s is string => !!s?.trim(),
      ),
    ),
  ];
  if (!numbers.length) return null;
  return (
    <div className="tt-phones">
      <strong>{tr(lang)("Contact us", "โทรติดต่อ")}</strong>
      {numbers.map((phone) => (
        <a key={phone} href={"tel:" + phone.replace(/[^+0-9]/g, "")}>
          <Phone size={16} /> {phone}
        </a>
      ))}
    </div>
  );
}

type PickProps = {
  lang: number;
  choice: Choice;
  update: (change: Partial<Choice>) => void;
};

export function FieldLabel({
  children,
  required,
}: {
  children: string;
  required: boolean;
}) {
  return (
    <span>
      {children}
      {required && <span aria-hidden="true">&nbsp;*</span>}
    </span>
  );
}

export function TravelDate({
  lang,
  choice,
  update,
  minDate,
  compact = false,
}: PickProps & { minDate: string; compact?: boolean }) {
  const t = tr(lang);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [month, setMonth] = useState(minDate.slice(0, 7));
  const [year, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, m - 1, 1));
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const move = (by: number) =>
    setMonth(new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7));
  const label = t("Travel date", "วันเดินทาง");
  const open = Boolean(anchor);
  return (
    <>
      <button
        type="button"
        className={"tt-field tt-date" + (compact ? " tt-box" : "")}
        aria-label={
          label +
          (choice.date ? " · " + calendarDate(choice.date, lang) : "") +
          (compact ? t(" (required)", " (จำเป็นต้องระบุ)") : "")
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(e) => {
          setMonth((choice.date || minDate).slice(0, 7));
          setAnchor(e.currentTarget);
        }}
      >
        <CalendarDays size={21} />
        <FieldLabel required={compact}>{label}</FieldLabel>
        <b>
          {choice.date
            ? calendarDate(choice.date, lang)
            : t("Select date", "เลือกวันที่")}
        </b>
      </button>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { role: "dialog", "aria-label": label } }}
      >
        <div className="tt-calendar">
          <div className="tt-row">
            <IconButton
              aria-label={t("Previous month", "เดือนก่อน")}
              disabled={month <= minDate.slice(0, 7)}
              onClick={() => move(-1)}
            >
              <ChevronLeft size={19} />
            </IconButton>
            <b aria-live="polite">
              {start.toLocaleDateString(lang ? "th-TH" : "en-GB", {
                month: "long",
                year: "numeric",
                timeZone: "Asia/Bangkok",
              })}
            </b>
            <IconButton
              aria-label={t("Next month", "เดือนถัดไป")}
              onClick={() => move(1)}
            >
              <ChevronRight size={19} />
            </IconButton>
          </div>
          <div className="tt-week">
            {(lang
              ? ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"]
              : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
            ).map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: (start.getUTCDay() + 6) % 7 }, (_, i) => (
              <span key={i} />
            ))}
            {Array.from({ length: last }, (_, i) => {
              const value = month + "-" + String(i + 1).padStart(2, "0");
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={choice.date === value}
                  disabled={value < minDate}
                  aria-label={calendarDate(value, lang)}
                  onClick={() => {
                    update({ date: value });
                    setAnchor(null);
                  }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="tt-row">
            <Button
              onClick={() => {
                update({ date: "" });
                setAnchor(null);
              }}
            >
              {t("Clear", "ล้างวันที่")}
            </Button>
            <Button
              onClick={() => {
                update({ date: minDate });
                setAnchor(null);
              }}
            >
              {calendarDate(minDate, lang)}
            </Button>
          </div>
        </div>
      </Popover>
    </>
  );
}

export function People({
  lang,
  choice,
  update,
  compact = false,
}: PickProps & { compact?: boolean }) {
  const t = tr(lang);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const adults = choice.count - choice.children;
  const label = t("Travellers", "ผู้เดินทาง");
  const controls = (
    <div className="tt-counters">
      {[
        { label: t("Adults", "ผู้ใหญ่"), value: adults, min: 1, child: false },
        {
          label: t("Children", "เด็ก"),
          value: choice.children,
          min: 0,
          child: true,
        },
      ].map(({ label, value, min, child }) => {
        const adjust = (by: number) =>
          update({
            count: choice.count + by,
            children: choice.children + (child ? by : 0),
          });
        return (
          <div key={label} className="tt-counter">
            <FieldLabel required={compact && !child}>{label}</FieldLabel>
            <div>
              <IconButton
                size="small"
                disabled={value <= min}
                aria-label={t("Remove ", "ลดจำนวน") + label}
                onClick={() => adjust(-1)}
              >
                <Minus size={17} />
              </IconButton>
              <strong aria-live="polite">{value}</strong>
              <IconButton
                size="small"
                disabled={choice.count >= 20}
                aria-label={t("Add ", "เพิ่มจำนวน") + label}
                onClick={() => adjust(1)}
              >
                <Plus size={17} />
              </IconButton>
            </div>
          </div>
        );
      })}
    </div>
  );
  if (compact) return controls;
  return (
    <>
      <button
        type="button"
        className="tt-field"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        <UsersRound size={21} />
        <span>{label}</span>
        <b>
          {choice.children > 0
            ? choice.count + " " + t("people", "คน")
            : t(
                adults + (adults === 1 ? " adult" : " adults"),
                "ผู้ใหญ่ " + adults + " คน",
              )}
        </b>
      </button>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { role: "dialog", "aria-label": label } }}
      >
        <div className="tt-guests">
          {controls}
          <Button
            fullWidth
            variant="contained"
            onClick={() => setAnchor(null)}
            startIcon={<Check size={17} />}
          >
            {t("Done", "เสร็จสิ้น")}
          </Button>
        </div>
      </Popover>
    </>
  );
}
