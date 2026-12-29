import { useEffect, useState } from "react";
import Image from "next/image";
import { Alert } from "@mui/material";
import { Bell, Eye, Mail } from "lucide-react";
import { useAdmin } from "./client";
import {
  tourSlots,
  tourRates,
  tourTimes,
  tourValidation,
} from "../tour-catalog";
import {
  bangkokTime,
  duration,
  money,
  photo,
  pickup,
  quotedMoney,
} from "../passenger/model";
import { reminderTime, renderTemplate, templateSample } from "../platform";
import { amounts, calculate, schedule } from "../server/booking-rules";
import type { Values } from "../server/settings";
import styles from "./ConfigPreview.module.css";

type Props = {
  area: string;
  values: Values;
  tour: number;
  template: Values["templates"][number];
  meta: { event: string; channel: string; locale: string; audience: string };
  samples: Record<string, Record<string, string | number>>;
};

function useDiscountWindow(values: Values) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const scheduled = Date.parse(values.discountStart) > now;
  const ended = Date.parse(values.discountEnd) <= now;
  return {
    scheduled,
    ended,
    current: values.discountEnabled && !scheduled && !ended,
  };
}

function Tour({ values, tour }: Props) {
  const { lang, t } = useAdmin();
  const route = values.tours[tour];
  const { current } = useDiscountWindow(values);
  const rates = tourRates({ ...values, discountEnabled: current }, route);
  const complete = !tourValidation(route);
  const fare = complete
    ? amounts(calculate(rates, false, "WEB", route.minDays ?? 1))
    : null;
  return (
    <article className={styles.tour}>
      <Image
        width={320}
        height={220}
        unoptimized
        src={photo(route)}
        alt={route.place[lang]}
      />
      <div className={styles.content}>
        <b className={route.active ? styles.on : styles.off}>
          {route.archived
            ? t("Archived", "เก็บเข้าคลัง")
            : route.active
              ? t("Available to book", "เปิดขาย")
              : t("Hidden from travellers", "ปิดขาย")}
        </b>
        {[lang, 1 - lang].map((i) => (
          <div key={i} lang={i ? "th" : "en"}>
            <small>{route.place[i]}</small>
            <strong className={styles.tourName}>
              {route.name[i].trim() || t("Missing title", "ยังไม่มีชื่อทัวร์")}
            </strong>
            {route.description[i] && (
              <p className={styles.body}>{route.description[i]}</p>
            )}
            <p>{route.stops.map((s) => s[i].trim() || "—").join(" → ")}</p>
            {route.plans.map((plan) => (
              <p key={plan.id}>
                <b>{plan.name[i]}</b> ·{" "}
                {plan.stops.map((s) => s[i].trim() || "—").join(" → ")}
              </p>
            ))}
          </div>
        ))}
        {fare && (
          <>
            <div className={styles.line}>
              <strong>
                {money(fare.total, lang)} {t("/ car", "/ คัน")}
              </strong>
              {fare.discountPercent > 0 && (
                <b className={styles.on}>
                  {t("Web discount", "ส่วนลดเว็บ")} {fare.discountPercent}%
                </b>
              )}
            </div>
            <small>
              {route.minDays > 1 && (
                <>
                  {route.minDays} {t("days", "วัน")} ·{" "}
                </>
              )}
              {t("Up to ", "สูงสุด ")}
              {route.maxPassengers}
              {t(" passengers", " คน")} · {duration(route, lang)}
              {route.kind !== "airport" && t(" per day", " ต่อวัน")}
            </small>
            {tourSlots(route).map((slot) => {
              const times = tourTimes(slot, route);
              return (
                <small key={slot}>
                  {times.meetTime !== times.departureTime && (
                    <>
                      {t("Meet", "นัดพบ")} {times.meetTime} ·{" "}
                    </>
                  )}
                  {route.kind === "airport"
                    ? t("Pickup", "เวลารับ")
                    : t("Travel", "เดินทาง")}{" "}
                  {times.departureTime}
                  {route.kind !== "airport" && "–" + times.returnTime}
                </small>
              );
            })}
          </>
        )}
      </div>
    </article>
  );
}

function Pricing({ values: v }: Props) {
  const { lang, t } = useAdmin();
  const { scheduled, ended, current } = useDiscountWindow(v);
  if (
    v.discountStart &&
    v.discountEnd &&
    Date.parse(v.discountEnd) <= Date.parse(v.discountStart)
  )
    return (
      <Alert severity="error">
        {t("End must be after start.", "เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม")}
      </Alert>
    );
  const valid = [v.baseFare, v.extraFare, v.discount].every(
    (n) =>
      n >= 0 && n <= 1000000 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-7,
  );
  if (!valid || v.baseFare < 0.01 || v.discount > 100)
    return (
      <Alert severity="error">
        {t(
          "Check fares and discount percentage.",
          "ตรวจสอบราคาและเปอร์เซ็นต์ส่วนลด",
        )}
      </Alert>
    );
  return (
    <>
      <small>
        {t("Out-of-town charter · 1 day", "รถเหมาต่างจังหวัด · 1 วัน")} ·{" "}
        {!v.discountEnabled
          ? t("Discount off", "ปิดส่วนลด")
          : scheduled
            ? t("Upcoming promotion", "โปรโมชันยังไม่เริ่ม")
            : ended
              ? t("Promotion ended", "โปรโมชันสิ้นสุดแล้ว")
              : t("Promotion active now", "อยู่ในช่วงโปรโมชัน")}
      </small>
      {[v.contactPhone, v.contactPhone2].filter(Boolean).map((phone, i) => (
        <small key={i}>{phone}</small>
      ))}
      <div className={styles.grid}>
        {(v.pickups?.filter((p) => p.active) ?? [undefined, undefined]).map(
          (point, i) => {
            const extra = point?.extra ?? Boolean(i);
            const web = amounts(calculate(v, extra, "WEB"));
            const manual = amounts(calculate(v, extra, "ADMIN"));
            const price = (n: number) => money(n, lang);
            const total = current ? web.total : manual.total;
            return (
              <article
                key={point?.id ?? String(extra)}
                className={styles.content}
              >
                <strong>{pickup(extra, lang, point).name}</strong>
                <small>
                  {price(web.baseFare)}
                  {extra && " + " + price(web.pickupFee)}
                </small>
                <div className={styles.line}>
                  <span>WEB · {t("Now", "ตอนนี้")}</span>
                  <b>{price(total)}</b>
                </div>
                {v.usdRate > 0 && (
                  <small>
                    {quotedMoney(total, lang, v.usdRate)}{" "}
                    {v.usdAuto && t("(manual fallback)", "(อัตราสำรอง)")}
                  </small>
                )}
                {v.depositPercent > 0 && v.depositPercent <= 100 && (
                  <small>
                    {t("Deposit preview", "ตัวอย่างเงินมัดจำ")} ·{" "}
                    {price(Math.round(total * v.depositPercent) / 100)} ·{" "}
                    {t("Collection off", "ปิดเรียกเก็บ")}
                  </small>
                )}
                {v.discountEnabled && (
                  <>
                    {!current && (
                      <div className={styles.line}>
                        <span>WEB · {t("Promotion", "ช่วงโปรโมชัน")}</span>
                        <b>{price(web.total)}</b>
                      </div>
                    )}
                    <small>
                      {t("Web discount", "ส่วนลดเว็บ")} {web.discountPercent}% · −
                      {price(web.discountAmount)}
                    </small>
                  </>
                )}
                <div className={styles.line}>
                  <span>ADMIN</span>
                  <b>{price(manual.total)}</b>
                </div>
              </article>
            );
          },
        )}
      </div>
    </>
  );
}

function Notification({ template, meta, samples }: Props) {
  const { t } = useAdmin();
  const { event, locale, channel, audience } = meta;
  const sample = templateSample(event, samples[locale]);
  const email = channel === "EMAIL";
  const Icon = email ? Mail : Bell;
  let heading, body;
  try {
    heading = renderTemplate(template.heading.trim(), sample);
    body = renderTemplate(template.body.trim(), sample);
  } catch {
    return (
      <Alert severity="error">
        {t(
          "Invalid template variable for this event.",
          "ตัวแปรในแม่แบบไม่ถูกต้องสำหรับเหตุการณ์นี้",
        )}
      </Alert>
    );
  }
  return (
    <>
      <small>
        {t("Sample data", "ข้อมูลตัวอย่าง")} ·{" "}
        {audience === "BOOKER"
          ? t("Booker", "ผู้จอง")
          : audience === "STAFF"
            ? t("Staff", "เจ้าหน้าที่")
            : t("Chat participant", "ผู้สนทนา")}{" "}
        · {locale}
      </small>
      <article className={styles.content}>
        <div className={styles.line}>
          <span className={styles.label}>
            <Icon size={17} />
            {email
              ? t("Email", "อีเมล")
              : t("In-app notification", "แจ้งเตือนในเว็บ")}
          </span>
          {!template.enabled && (
            <b className={styles.off}>{t("Sending off", "ปิดส่ง")}</b>
          )}
        </div>
        <strong lang={locale}>
          {heading || t("Missing subject", "ยังไม่มีหัวข้อ")}
        </strong>
        <p lang={locale} className={styles.body}>
          {body || t("Missing message", "ยังไม่มีข้อความ")}
        </p>
      </article>
    </>
  );
}

function Reminders({ values: { reminders, leadMinutes, tours } }: Props) {
  const example = tours.find((r) => r.active);
  const { t, lang } = useAdmin();
  if (!reminders)
    return <p>{t("Trip reminders are off.", "ปิดการเตือนวันเดินทาง")}</p>;
  if (!Number.isInteger(leadMinutes) || leadMinutes < 1 || leadMinutes > 1440)
    return (
      <Alert severity="error">
        {t("Enter 1–1,440 whole minutes.", "ระบุจำนวนเต็ม 1–1,440 นาที")}
      </Alert>
    );
  return (
    <>
      <small>
        {t("Sample schedule · Bangkok time", "ตัวอย่างกำหนดการ · เวลาไทย")}
      </small>
      <div className={styles.grid}>
        {tourSlots(example).map((slot) => {
          const { meetingAt, meetTime } = schedule(
            {
              slot,
              date: "2027-01-15",
              extra: false,
            },
            example,
          );
          return (
            <div key={slot} className={styles.content}>
              <small>
                {t("Meeting", "นัดพบ")} {meetTime}
              </small>
              <strong className={styles.label}>
                <Bell size={17} />
                {t("Reminder", "แจ้งเตือน")}{" "}
                {bangkokTime(
                  reminderTime(meetingAt, leadMinutes).toISOString(),
                  lang,
                )}
              </strong>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Developer({ values: v }: Props) {
  const { t } = useAdmin();
  const valid =
    Number.isInteger(v.quoteMinutes) &&
    v.quoteMinutes >= 1 &&
    v.quoteMinutes <= 60;
  const rows = [
    [
      t("Passenger chat", "แชตผู้โดยสาร"),
      !v.chat
        ? t("Chat is off", "ปิดแชต")
        : v.ai
          ? t("Automatic replies and staff", "ตอบอัตโนมัติและติดต่อเจ้าหน้าที่")
          : t("Staff only", "เจ้าหน้าที่เท่านั้น"),
    ],
    [
      t("QR redirects", "ลิงก์ป้าย QR"),
      v.qr
        ? t("Active signs open their destination", "เปิดปลายทางของป้ายที่ใช้งานอยู่")
        : t("Unavailable sign page", "แสดงหน้าป้ายไม่พร้อมใช้งาน"),
    ],
    [
      t("Quote validity", "อายุใบเสนอราคา"),
      valid
        ? v.quoteMinutes + t(" min", " นาที")
        : t("Enter 1–60 whole minutes", "ระบุจำนวนเต็ม 1–60 นาที"),
    ],
    [t("Simulated email", "อีเมลจำลอง"), v.simulation],
  ];
  return (
    <div className={styles.content}>
      {rows.map(([label, value]) => (
        <div className={styles.line} key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

const views: Record<string, React.ComponentType<Props>> = {
  tours: Tour,
  pricing: Pricing,
  "notifications/templates": Notification,
  "notifications/rules": Reminders,
  "developer/settings": Developer,
};
export default function ConfigPreview(props: Props) {
  const { t } = useAdmin();
  const View = views[props.area];
  const title = t("Live preview", "ตัวอย่างแบบสด");
  return View ? (
    <section aria-label={title} className={styles.preview}>
      <h3 className={styles.label}>
        <Eye size={18} />
        {title}
      </h3>
      <View {...props} />
    </section>
  ) : null;
}
