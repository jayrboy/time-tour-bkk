import { useState } from "react";
import Image from "next/image";
import {
  Button,
  Checkbox,
  FormControlLabel,
  TextField,
  ToggleButtonGroup,
  ToggleButton,
  Alert,
} from "@mui/material";
import {
  Clock3,
  CircleCheck,
  MapPin,
  ExternalLink,
  BusFront,
  CarFront,
  TicketCheck,
  Printer,
  MessagesSquare,
} from "lucide-react";
import { People, TravelDate } from "./Fields";
import Itinerary from "./Itinerary";
import {
  bangkokTime,
  calendarDate,
  money,
  mapURL,
  photo,
  pickup,
  preview,
  request,
  rowTimes,
  tr,
  type Booking,
  type Choice,
  type Config,
  type Contact,
  type Fare,
  type Quote,
  type Slot,
  type Tour,
} from "./model";

export function Breakdown({ fare, lang }: { fare: Fare; lang: number }) {
  const t = tr(lang);
  const currency = (n: number) => money(n, lang);
  return (
    <div className="tt-breakdown">
      <div>
        <span>{t("1 × 4-seat private car", "รถ 4 ที่นั่ง 1 คัน")}</span>
        <span>{currency(fare.baseFare)}</span>
      </div>
      <div>
        <span>{t("Pickup fee", "ค่ารับเพิ่ม")}</span>
        <span>{currency(fare.pickupFee)}</span>
      </div>
      <div>
        <span>{t("Subtotal", "ยอดก่อนลด")}</span>
        <span>{currency(fare.subtotal)}</span>
      </div>
      {fare.discountPercent > 0 && (
        <div className="tt-savings">
          <span>
            {t("Online booking discount", "ส่วนลดจองผ่านเว็บ")} (
            {fare.discountPercent}%)
          </span>
          <span>−{currency(fare.discountAmount)}</span>
        </div>
      )}
      <div className="tt-total">
        <span>
          {fare.discountPercent
            ? t("Total after discount", "ยอดสุทธิหลังหักส่วนลด")
            : t("Total", "ยอดสุทธิ")}
        </span>
        <strong>{currency(fare.total)}</strong>
      </div>
    </div>
  );
}

function Meeting({
  lang,
  extra,
  times,
}: {
  lang: number;
  extra: boolean;
  times: ReturnType<typeof rowTimes>;
}) {
  const t = tr(lang);
  const stop = pickup(extra, lang);
  return (
    <div className="tt-meet">
      <a
        href={mapURL(stop.point)}
        target="_blank"
        rel="noreferrer"
        className="tt-link"
      >
        <MapPin size={17} />
        {stop.name}
        <ExternalLink size={14} />
      </a>
      <div className="tt-hours">
        <span>
          {t("Meet", "นัดพบ")}
          <b>{times.meetTime}</b>
        </span>
        <span>
          {t("Depart", "รถออก")}
          <b>{times.departureTime}</b>
        </span>
        <span>
          {t("Return approx.", "กลับประมาณ")}
          <b>{times.returnTime}</b>
        </span>
      </div>
      <small>
        {t(
          "Bangkok time (UTC+7) · Return to this pickup point",
          "เวลาไทย (UTC+7) · กลับมาส่งยังจุดรับเดิม",
        )}
      </small>
    </div>
  );
}

function Included({ lang }: { lang: number }) {
  const t = tr(lang);
  return (
    <div className="tt-policy">
      <p>
        <b>{t("Included", "รวมแล้ว")}</b> ·{" "}
        {t("Round trip, driver and fuel", "รถไปกลับ คนขับและน้ำมัน")}
      </p>
      <p>
        <b>{t("Pay separately", "ชำระเอง")}</b> ·{" "}
        {t("Meals and admission fees", "ค่าอาหารและค่าเข้าชม")}
      </p>
      <p>
        {t(
          "Confirmation is instant if a car is still available. No online payment is collected. Request changes or cancellation in My trips. Your original trip stays booked until staff confirm the change.",
          "ระบบยืนยันการจองทันทีเมื่อยังมีรถว่าง ไม่มีการเรียกเก็บเงินออนไลน์ ขอเลื่อนหรือยกเลิกได้ในหน้าการจองของฉัน การจองเดิมยังมีผลจนกว่าเจ้าหน้าที่จะยืนยันการเปลี่ยนแปลง",
        )}
      </p>
    </div>
  );
}

export function QuoteInfo({ lang, quote }: { lang: number; quote: Quote }) {
  const t = tr(lang);
  return (
    <div className="tt-checked" role="status">
      <b>
        <CircleCheck size={17} />
        {t("Available when checked at", "รถว่างเมื่อตรวจเวลา")}{" "}
        {bangkokTime(quote.checkedAt, lang)}
      </b>
      <p>
        {t("Quote valid until", "ราคานี้ใช้ได้ถึง")}{" "}
        {bangkokTime(quote.expiresAt, lang)} · {t("Bangkok time", "เวลาไทย")}
      </p>
      <p>
        {t(
          "We’ll check availability again when you confirm. No car is held yet.",
          "ระบบจะตรวจที่ว่างอีกครั้งเมื่อกดยืนยันการจอง ยังไม่ได้กันรถไว้",
        )}
      </p>
    </div>
  );
}

export function Detail({
  lang,
  choice,
  config,
  minDate,
  update,
  quote,
  onChat,
}: {
  lang: number;
  choice: Choice;
  config: Config;
  minDate: string;
  update: (change: Partial<Choice>) => void;
  quote: Quote | null;
  onChat: () => void;
}) {
  const t = tr(lang);
  const tour = config.tours[choice.trip];
  const fare = quote ?? preview(config, choice.extra);
  const shift = rowTimes(choice.slot);
  const sharedPhrase = t(
    "Daily charter based on distance",
    "เหมารายวันเป็นระยะทาง",
  );
  return (
    <>
      <div className="tt-detail-heading">
        <div>
          <p>
            {t("Bangkok", "กรุงเทพฯ")} → {tour.place[lang]} ·{" "}
            <Clock3 size={15} /> 11 {t("hours", "ชม.")}
          </p>
          <h2>{tour.name[lang]}</h2>
          <p>
            {t("Private car", "รถเหมาส่วนตัว")} · {money(fare.total, lang)} /{" "}
            {t("car", "คัน")}
          </p>
          <p>
            {t("Shared tour", "ทัวร์ร่วม")} · {sharedPhrase}
          </p>
        </div>
        <div className="tt-thumbnail">
          <Image src={photo(tour)} alt="" fill sizes="150px" />
        </div>
      </div>
      <h3>{t("Where to meet", "ขึ้นรถที่ไหน")}</h3>
      <Meeting lang={lang} extra={choice.extra} times={shift} />
      <p className="tt-note">
        {t(
          "Meet your driver at street level by the exit sign.",
          "พบคนขับที่ป้ายทางออกระดับถนน",
        )}
      </p>
      <Itinerary lang={lang} choice={choice} tour={tour} />
      <div id="tt-options" className="tt-options">
        <h3>{t("Plan your ride", "เลือกการเดินทาง")}</h3>
        <ToggleButtonGroup
          fullWidth
          exclusive
          color="primary"
          value={choice.shared ? "shared" : "private"}
          onChange={(_, value) => {
            if (value) update({ shared: value === "shared" });
          }}
        >
          <ToggleButton value="private">
            <CarFront size={19} />
            {t("Private car", "รถเหมาส่วนตัว")}
          </ToggleButton>
          <ToggleButton value="shared">
            <BusFront size={19} />
            {t("Shared tour", "ทัวร์ร่วม")}
          </ToggleButton>
        </ToggleButtonGroup>
        <div className="tt-grid-two">
          <TravelDate {...{ choice, lang, minDate, update }} compact />
          <label className="tt-box">
            {t("Departure", "รอบรถออก")}
            <select
              value={choice.slot}
              onChange={(e) => update({ slot: e.target.value as Slot })}
            >
              <option value="morning">07:30 – 18:00</option>
              <option value="late">08:30 – 19:00</option>
            </select>
          </label>
        </div>
        <label className="tt-box">
          {t("Pickup point", "จุดรับ")}
          <select
            value={+choice.extra}
            onChange={(e) => update({ extra: e.target.value === "1" })}
          >
            <option value={0}>{pickup(false, lang).name}</option>
            <option value={1}>
              {pickup(true, lang).name}
              {!choice.shared ? " + " + money(config.extraFare, lang) : ""}
            </option>
          </select>
        </label>
        <People {...{ lang, choice, update }} compact />
        <small>
          {t("Each adult and child uses one seat.", "ผู้ใหญ่และเด็กนับคนละหนึ่งที่นั่ง")}
        </small>
        {choice.shared ? (
          <Alert severity="info">
            {sharedPhrase}.{" "}
            {t(
              "Ask our team for a quote before booking.",
              "กรุณาสอบถามราคากับเจ้าหน้าที่ก่อนจอง",
            )}
          </Alert>
        ) : choice.count > 4 ? (
          <Alert severity="warning">
            {t(
              "A private car seats up to four. Select a shared tour or speak to our team for a larger group.",
              "รถเหมาหนึ่งคันรองรับได้ไม่เกิน 4 คน สำหรับกลุ่มใหญ่ให้เลือกทัวร์ร่วมหรือติดต่อเจ้าหน้าที่",
            )}
          </Alert>
        ) : (
          <>
            <h3>
              {quote
                ? t("Your quote", "ราคาที่ตรวจแล้ว")
                : t("Estimated fare", "ราคาโดยประมาณ")}
            </h3>
            <Breakdown fare={fare} lang={lang} />
            {quote && <QuoteInfo quote={quote} lang={lang} />}
          </>
        )}
      </div>
      <Included lang={lang} />
      <p className="tt-note">
        {t(
          "Check Notifications on your travel day for a reminder. Email delivery is simulated.",
          "ดูการเตือนวันเดินทางได้ในกล่องแจ้งเตือน ระบบจำลองการส่งอีเมล",
        )}
      </p>
      {config.chat && (
        <Button startIcon={<MessagesSquare size={18} />} onClick={onChat}>
          {t("Talk to a team member", "ติดต่อเจ้าหน้าที่")}
        </Button>
      )}
    </>
  );
}

function Summary({
  choice,
  tour,
  lang,
  price,
}: {
  choice: Choice | Booking;
  tour: Tour;
  lang: number;
  price: Fare;
}) {
  const t = tr(lang);
  return (
    <>
      <h3>
        {("tourName" in choice && choice.tourName?.[lang]) || tour.name[lang]}
      </h3>
      <p className="tt-summary">
        {calendarDate(choice.date, lang)} · {choice.count}{" "}
        {t(choice.count === 1 ? "traveller" : "travellers", "คน")} (
        {t("children", "เด็ก")} {choice.children})
      </p>
      <Meeting
        lang={lang}
        extra={choice.extra}
        times={"meetTime" in choice ? choice : rowTimes(choice.slot)}
      />
      <Breakdown lang={lang} fare={price} />
    </>
  );
}
export function Checkout({
  lang,
  tour,
  choice,
  quote,
  contact,
  setContact,
  busy,
  submit,
}: {
  lang: number;
  tour: Tour;
  choice: Choice;
  quote: Quote;
  contact: Contact;
  setContact: (contact: Contact) => void;
  busy: boolean;
  submit: () => void;
}) {
  const t = tr(lang);
  const patch = (fields: Partial<Contact>) =>
    setContact({ ...contact, ...fields });
  const [tried, setTried] = useState(false);
  const invalid = {
    name: !contact.name.trim(),
    email: !/^\S+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim()),
    phone:
      contact.phone.trim() !== "" &&
      (!/^\+?[\d ()-]{6,24}$/.test(contact.phone.trim()) ||
        !/^\d{6,15}$/.test(contact.phone.replace(/\D/g, ""))),
    accepted: !contact.accepted,
  };
  return (
    <form
      id="tt-checkout"
      noValidate
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        const field = Object.entries(invalid).find(([, bad]) => bad);
        if (field) {
          (
            e.currentTarget.elements.namedItem(field[0]) as HTMLElement
          )?.focus();
          return;
        }
        submit();
      }}
    >
      <h2>{t("Review your booking", "ตรวจสอบการจอง")}</h2>
      <Summary choice={choice} tour={tour} lang={lang} price={quote} />
      <QuoteInfo lang={lang} quote={quote} />
      <Included lang={lang} />
      <h3>{t("Contact details", "ข้อมูลติดต่อ")}</h3>
      <fieldset className="tt-contact" disabled={busy}>
        <TextField
          required
          fullWidth
          label={t("Full name", "ชื่อและนามสกุล")}
          name="name"
          autoComplete="name"
          slotProps={{ htmlInput: { maxLength: 120 } }}
          value={contact.name}
          onChange={(e) => patch({ name: e.target.value })}
          error={tried && invalid.name}
          helperText={
            tried && invalid.name
              ? t("Enter your name.", "กรุณากรอกชื่อ")
              : undefined
          }
        />
        <TextField
          required
          fullWidth
          type="email"
          label={t("Email address", "อีเมล")}
          name="email"
          autoComplete="email"
          slotProps={{ htmlInput: { maxLength: 254 } }}
          value={contact.email}
          onChange={(e) => patch({ email: e.target.value })}
          error={tried && invalid.email}
          helperText={
            tried && invalid.email
              ? t("Enter a valid email address.", "กรุณากรอกอีเมลให้ถูกต้อง")
              : t(
                  "Use this email to identify your booking. Delivery is simulated, so check Notifications for trip details.",
                  "ใช้อีเมลนี้เพื่อยืนยันการจอง ระบบจำลองการส่งอีเมล โปรดดูรายละเอียดทริปในกล่องแจ้งเตือน",
                )
          }
        />
        <TextField
          fullWidth
          type="tel"
          name="phone"
          autoComplete="tel"
          label={t("Phone number (optional)", "เบอร์โทรศัพท์ (ไม่บังคับ)")}
          value={contact.phone}
          onChange={(e) => patch({ phone: e.target.value })}
          error={tried && invalid.phone}
          helperText={
            tried && invalid.phone
              ? t(
                  "Enter 6–15 digits with an optional country code.",
                  "กรอกตัวเลข 6–15 หลัก ระบุรหัสประเทศได้",
                )
              : t("International numbers welcome.", "รองรับรหัสประเทศ")
          }
        />
        <label className="tt-box">
          {t("Notification language", "ภาษาที่รับแจ้งเตือน")}
          <select
            value={contact.locale}
            onChange={(e) => patch({ locale: Number(e.target.value) })}
          >
            <option value={0}>English</option>
            <option value={1}>ไทย</option>
          </select>
        </label>
        <FormControlLabel
          control={
            <Checkbox
              required
              name="accepted"
              checked={contact.accepted}
              onChange={(e) => patch({ accepted: e.target.checked })}
            />
          }
          label={t(
            "I agree to the trip terms and understand that itineraries are examples and email delivery is simulated.",
            "ฉันยอมรับเงื่อนไขทริปและเข้าใจว่าโปรแกรมเป็นตัวอย่างและระบบจำลองการส่งอีเมล",
          )}
        />
        {tried && invalid.accepted && (
          <Alert severity="error">
            {t(
              "Please accept the trip terms to continue.",
              "โปรดยอมรับเงื่อนไขทริปก่อนดำเนินการต่อ",
            )}
          </Alert>
        )}
      </fieldset>
    </form>
  );
}

export function Receipt({
  row,
  tour,
  lang,
  onChat,
  onUpdate,
}: {
  row: Booking;
  tour: Tour;
  lang: number;
  onChat?: () => void;
  onUpdate: (row: Booking) => void;
}) {
  const t = tr(lang);
  const [mode, setMode] = useState<"cancel" | "reschedule" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<"saved" | "failed" | null>(null);
  const confirmed = row.status === "CONFIRMED";
  async function changeLocale(locale: number) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await request<{ row?: Booking }>("notificationLocale", {
        ref: row.ref,
        locale,
      });
      if (!result.row) throw Error();
      onUpdate(result.row);
      setNotice("saved");
    } catch {
      setNotice("failed");
    } finally {
      setBusy(false);
    }
  }
  const change = async (reason: string) => {
    if (busy || !mode) return;
    setBusy(true);
    try {
      const response = await request<{ ok: boolean }>("requestChange", {
        ref: row.ref,
        request: mode,
        reason,
      });
      if (!response.ok) throw Error();
      onUpdate({ ...row, changeRequested: mode });
      setMode(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tt-receipt">
      <div className="tt-verified">
        <TicketCheck size={32} />
        <div>
          <h2>
            {confirmed
              ? t("Booking confirmed", "ยืนยันการจองแล้ว")
              : t("Booking cancelled", "ยกเลิกการจองแล้ว")}
          </h2>
          <strong>{row.ref}</strong>
        </div>
      </div>
      <Summary choice={row} tour={tour} lang={lang} price={row} />
      {confirmed && (
        <>
          <p>
            <b>{t("Payment pending", "ยังไม่ได้ชำระเงิน")}</b> ·{" "}
            {t(
              "No online payment was collected. Contact the team for payment instructions.",
              "ระบบไม่ได้เรียกเก็บเงินออนไลน์ โปรดสอบถามวิธีชำระเงินกับเจ้าหน้าที่",
            )}
          </p>
          <p>
            {t(
              "Meals and admission are separate. Check Notifications for the trip reminder. Email delivery is simulated.",
              "ค่าอาหารและค่าเข้าชมจ่ายเอง ดูการเตือนวันเดินทางในกล่องแจ้งเตือน ระบบจำลองการส่งอีเมล",
            )}
          </p>
          <label className="tt-box tt-noprint">
            {t(
              "Language for future notifications",
              "ภาษาสำหรับการแจ้งเตือนครั้งถัดไป",
            )}
            <select
              disabled={busy}
              value={row.locale === "th-TH" ? 1 : 0}
              onChange={(e) => void changeLocale(+e.target.value)}
            >
              <option value={0}>English</option>
              <option value={1}>ไทย</option>
            </select>
          </label>
          {notice && (
            <Alert
              className="tt-noprint"
              severity={notice === "saved" ? "success" : "error"}
            >
              {notice === "saved"
                ? t("Notification language saved.", "บันทึกภาษาแจ้งเตือนแล้ว")
                : t(
                    "Could not save the language. Try again.",
                    "บันทึกภาษาไม่ได้ กรุณาลองใหม่",
                  )}
            </Alert>
          )}
        </>
      )}
      <div className="tt-noprint">
        <div className="tt-actions">
          <Button
            variant="outlined"
            startIcon={<Printer size={17} />}
            onClick={() => window.print()}
          >
            {t("Save or print", "บันทึกหรือพิมพ์")}
          </Button>
          {onChat && (
            <Button startIcon={<MessagesSquare size={17} />} onClick={onChat}>
              {t("Talk to a team member", "ติดต่อเจ้าหน้าที่")}
            </Button>
          )}
        </div>
        {confirmed &&
          (row.changeRequested ? (
            <Alert severity="info">
              {row.changeRequested === "cancel"
                ? t("Cancellation requested.", "ส่งคำขอยกเลิกแล้ว")
                : t("Date change requested.", "ส่งคำขอเลื่อนแล้ว")}{" "}
              {t(
                "Your booking remains confirmed until the team approves the change.",
                "การจองยังมีผลจนกว่าเจ้าหน้าที่จะยืนยันการเปลี่ยนแปลง",
              )}
            </Alert>
          ) : mode ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void change(
                  String(new FormData(e.currentTarget).get("reason") || ""),
                );
              }}
            >
              <h3>
                {mode === "cancel"
                  ? t("Request cancellation", "ขอยกเลิกการจอง")
                  : t("Request a date change", "ขอเลื่อนวันเดินทาง")}
              </h3>
              <p>
                {t(
                  "Your trip stays confirmed until staff approve this request.",
                  "การจองเดิมยังมีผลจนกว่าเจ้าหน้าที่จะอนุมัติคำขอ",
                )}
              </p>
              <TextField
                name="reason"
                multiline
                minRows={2}
                fullWidth
                required
                label={
                  mode === "cancel"
                    ? t("Reason", "เหตุผล")
                    : t("Preferred date and details", "วันที่ต้องการและรายละเอียด")
                }
                slotProps={{ htmlInput: { maxLength: 1000 } }}
              />
              {failed && (
                <Alert severity="error">
                  {t(
                    "Could not send the request. Reopen My trips to check its status.",
                    "ส่งคำขอไม่ได้ เปิดการจองของฉันอีกครั้งเพื่อตรวจสอบสถานะ",
                  )}
                </Alert>
              )}
              <div className="tt-actions">
                <Button variant="contained" type="submit" disabled={busy}>
                  {t("Send request", "ส่งคำขอ")}
                </Button>
                <Button disabled={busy} onClick={() => setMode(null)}>
                  {t("Back", "ย้อนกลับ")}
                </Button>
              </div>
            </form>
          ) : (
            <div className="tt-actions">
              <Button onClick={() => setMode("reschedule")}>
                {t("Request a date change", "ขอเลื่อนวันเดินทาง")}
              </Button>
              <Button onClick={() => setMode("cancel")} color="error">
                {t("Request cancellation", "ขอยกเลิกการจอง")}
              </Button>
            </div>
          ))}
      </div>
    </div>
  );
}
