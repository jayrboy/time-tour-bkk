import { useState } from "react";
import Image from "next/image";
import {
  Button,
  Checkbox,
  FormControlLabel,
  TextField,
  Alert,
} from "@mui/material";
import {
  Clock3,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  MapPin,
  ExternalLink,
  TicketCheck,
  Printer,
  MessagesSquare,
} from "lucide-react";
import { ContactPhones, FieldLabel, People, TravelDate } from "./Fields";
import { pickupDue, pickupPaymentPercent } from "../fares";
import { tourSlots } from "../tour-catalog";
import { marketGallery } from "../trips";
import type { Notice } from "../server/notifications";
import { defaultPickups, type Pickup } from "../master-data";
import Itinerary from "./Itinerary";
import {
  bangkokTime,
  travelDates,
  quotedMoney,
  duration,
  largeBagCounts,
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

export function Breakdown({
  fare,
  lang,
  days = 1,
  usdRate,
  pickupPercent,
}: {
  fare: Fare;
  lang: number;
  days?: number;
  usdRate?: number;
  pickupPercent?: number;
}) {
  const t = tr(lang);
  const currency = (n: number) => money(n, lang);
  return (
    <div className="tt-breakdown">
      <div>
        <span>
          {t("1 × private car", "รถเหมาส่วนตัว 1 คัน")}
          {days > 1 && t(" · " + days + " days", " · " + days + " วัน")}
        </span>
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
      {usdRate && (
        <div>
          <span>{t("USD estimate", "ประมาณเป็นดอลลาร์สหรัฐ")}</span>
          <strong>{quotedMoney(fare.total, lang, usdRate)}</strong>
        </div>
      )}
      {pickupPercent !== undefined && (
        <div>
          <span>
            {t(
              `Pay ${pickupPercent}% when your driver picks you up`,
              `ชำระ ${pickupPercent}% ของยอดสุทธิเมื่อคนขับมารับ`,
            )}
          </span>
          <strong>{currency(pickupDue(fare.total, pickupPercent))}</strong>
        </div>
      )}
    </div>
  );
}

function Meeting({
  lang,
  stop,
  times,
  hotelAddress,
  airport,
}: {
  hotelAddress?: string;
  airport?: boolean;
  lang: number;
  stop: ReturnType<typeof pickup>;
  times: ReturnType<typeof rowTimes>;
}) {
  const t = tr(lang);
  return (
    <div className="tt-meet">
      {hotelAddress !== undefined ? (
        <strong className="tt-address">
          <MapPin size={17} />{" "}
          {hotelAddress.trim() ||
            t("Your Bangkok hotel", "โรงแรมของคุณในกรุงเทพฯ")}
        </strong>
      ) : (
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
      )}
      <div className="tt-hours">
        <span>
          {t("Pickup", "นัดรับ")}
          <b>{times.meetTime}</b>
        </span>
        {times.departureTime !== times.meetTime && (
          <span>
            {t("Depart", "รถออก")}
            <b>{times.departureTime}</b>
          </span>
        )}
        {!airport && (
          <span>
            {t("Return approx.", "กลับประมาณ")}
            <b>{times.returnTime}</b>
          </span>
        )}
      </div>
      <small>
        {airport
          ? t(
              "Bangkok time (UTC+7) · One way to Suvarnabhumi Airport",
              "เวลาไทย (UTC+7) · เที่ยวเดียวไปสนามบินสุวรรณภูมิ",
            )
          : t(
              "Bangkok time (UTC+7) · Return to this pickup point",
              "เวลาไทย (UTC+7) · กลับมาส่งยังจุดรับเดิม",
            )}
      </small>
    </div>
  );
}

function Exclusions({ lang, tour }: { lang: number; tour: Tour }) {
  const t = tr(lang);
  const ancientCity =
    tour?.image === "/api/covers/ancient-city" ||
    (tour?.id === 12 &&
      tour.provinceId === "samut-prakan" &&
      tour.kind === "province");
  return (
    <p>
      <b>{t("Not included", "ไม่รวม")}</b> ·{" "}
      {t(
        "Expressway tolls, tollway fees and parking",
        "ค่าทางด่วน ค่าโทลล์เวย์ และค่าที่จอดรถ",
      )}
      {ancientCity
        ? t(
            ", meals and Ancient City admission tickets",
            " รวมถึงค่าอาหารและค่าบัตรเข้าชมเมืองโบราณ",
          )
        : tour?.kind !== "airport" &&
          t(", meals and admission fees", " รวมถึงค่าอาหารและค่าเข้าชม")}
    </p>
  );
}
function Included({ lang, tour }: { lang: number; tour: Tour }) {
  const t = tr(lang);
  return (
    <div className="tt-policy">
      <p>
        <b>{t("Included", "รวมแล้ว")}</b> ·{" "}
        {tour.kind === "airport"
          ? t("One-way transfer, driver and fuel", "รถเที่ยวเดียว คนขับและน้ำมัน")
          : t("Round trip, driver and fuel", "รถไปกลับ คนขับและน้ำมัน")}
      </p>
      <Exclusions lang={lang} tour={tour} />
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

const creditedPhotos = new Set([
  ...marketGallery,
  "/api/covers/ko-kret",
  "/api/covers/ancient-city",
]);

function TourGallery({ tour, lang }: { tour: Tour; lang: number }) {
  const t = tr(lang);
  const photos = [tour.image, ...tour.gallery];
  const [selected, setSelected] = useState(0);
  const current = selected % photos.length;
  const image = photos[current];
  const src = photo({ image });
  const portrait = image === "/api/covers/phanan-choeng";
  const alt = portrait
    ? t("Luang Pho To, Wat Phanan Choeng", "หลวงพ่อโต วัดพนัญเชิง")
    : image === "/api/covers/ayothaya-market"
      ? t("Ayothaya Floating Market", "ตลาดน้ำอโยธยา")
      : tour.name[lang];
  return (
    <div
      className="tt-gallery"
      role="group"
      aria-label={t("Tour photos", "ภาพทัวร์")}
    >
      <Image
        src={src}
        alt={alt}
        style={
          portrait ? { objectFit: "contain", background: "#143833" } : undefined
        }
        unoptimized={src.startsWith("/api/")}
        fill
        sizes="(max-width: 880px) 92vw, 790px"
      />
      <button
        className="tt-plain"
        type="button"
        aria-label={t("Previous photo", "ภาพก่อนหน้า")}
        onClick={() =>
          setSelected((current + photos.length - 1) % photos.length)
        }
      >
        <ChevronLeft />
      </button>
      <span aria-live="polite">
        {current + 1} / {photos.length}
      </span>
      <button
        className="tt-plain"
        type="button"
        aria-label={t("Next photo", "ภาพถัดไป")}
        onClick={() => setSelected((current + 1) % photos.length)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}

export function Detail({
  lang,
  choice,
  config,
  minDate,
  firstSlot,
  update,
  quote,
  hotelAddress,
  onAddress,
  usdRate,
  onChat,
}: {
  lang: number;
  choice: Choice;
  config: Config;
  minDate: string;
  firstSlot: Slot;
  update: (change: Partial<Choice>) => void;
  quote: Quote | null;
  hotelAddress: string;
  onAddress: (v: string) => void;
  usdRate?: number;
  onChat: () => void;
}) {
  const t = tr(lang);
  const tour = config.tours[choice.trip];
  const pickups = (config.pickups ?? defaultPickups).filter(
    (item) => item.active && (tour.kind !== "airport" || item.id === "hotel"),
  );
  const pickupItem = pickups.find((item) => item.id === choice.pickupId);
  const isHotel = pickupItem?.id === "hotel";
  const airport = tour.kind === "airport";
  const slots = tourSlots(tour);
  const minDays = tour.minDays ?? 1;
  const days = choice.days ?? minDays;
  const fare = quote ?? preview(config, choice.extra, tour, days);
  const shift = quote ?? rowTimes(choice.slot, tour);
  const capacity = tour.maxPassengers ?? 4;
  const description = tour.description?.[lang] || tour.description?.[1 - lang];

  return (
    <>
      <div className="tt-detail-heading">
        <div>
          <p>
            {t("Bangkok", "กรุงเทพฯ")} → {tour.place[lang]} ·{" "}
            <Clock3 size={15} /> {duration(tour, lang)}
          </p>
          <h2>{tour.name[lang]}</h2>
          <p>
            {t("Private car", "รถเหมาส่วนตัว")} ·{" "}
            {quotedMoney(fare.total, lang, usdRate)} / {t("car", "คัน")}
          </p>
        </div>
        {!tour.gallery?.length && (
          <div className="tt-thumbnail">
            <Image
              src={photo(tour)}
              alt=""
              unoptimized={tour.image.startsWith("/api/tour-images/")}
              fill
              sizes="150px"
            />
          </div>
        )}
      </div>
      {description && <p className="tt-description">{description}</p>}
      {!!tour.gallery?.length && (
        <TourGallery key={tour.id} tour={tour} lang={lang} />
      )}
      {(creditedPhotos.has(tour.image) ||
        tour.gallery?.some((image) => creditedPhotos.has(image))) && (
        <small>
          <a
            href="/covers/photo-credits.txt"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("Photo credits", "เครดิตภาพ")}
          </a>
        </small>
      )}
      <h3>{t("Where to meet", "ขึ้นรถที่ไหน")}</h3>
      {pickupItem ? (
        <>
          <Meeting
            lang={lang}
            stop={pickup(choice.extra, lang, pickupItem, quote ?? undefined)}
            times={shift}
            hotelAddress={isHotel ? hotelAddress : undefined}
            airport={airport}
          />
          {!!tour.plans?.length && (
            <label className="tt-box">
              {t("Itinerary plan", "แผนการเดินทาง")}
              <select
                value={choice.planId ?? ""}
                onChange={(e) =>
                  update({ planId: e.target.value || undefined })
                }
              >
                <option value="">{t("Main itinerary", "แผนหลัก")}</option>
                {tour.plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name[lang]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Itinerary
            key={choice.planId ?? "main"}
            lang={lang}
            choice={choice}
            tour={tour}
            pickupItem={pickupItem}
            quote={quote}
          />
        </>
      ) : (
        <Alert severity="warning">
          {t(
            "This pickup point is no longer available. Select another one below.",
            "จุดรับนี้ปิดให้บริการแล้ว กรุณาเลือกจุดรับใหม่ด้านล่าง",
          )}
        </Alert>
      )}
      <div id="tt-options" className="tt-options">
        <h3>{t("Plan your ride", "เลือกการเดินทาง")}</h3>
        {!airport && (
          <>
            <label className="tt-box">
              {t("Number of days", "จำนวนวันเดินทาง")}
              <select
                value={days}
                onChange={(e) => update({ days: Number(e.target.value) })}
              >
                {Array.from({ length: 8 - minDays }, (_, i) => i + minDays).map(
                  (n) => (
                    <option key={n} value={n}>
                      {n} {t(n === 1 ? "day" : "days", "วัน")}
                    </option>
                  ),
                )}
              </select>
            </label>
            <small>
              {minDays > 1 &&
                t(`Minimum ${minDays} days · `, `ขั้นต่ำ ${minDays} วัน · `)}
              {choice.date && travelDates(choice.date, days, lang)}
            </small>
          </>
        )}
        <div className="tt-grid-two">
          <TravelDate
            {...{ choice, lang, minDate }}
            update={(next) =>
              update(
                next.date === minDate &&
                  slots.indexOf(choice.slot) < slots.indexOf(firstSlot)
                  ? { ...next, slot: firstSlot }
                  : next,
              )
            }
            compact
          />
          <label className="tt-box">
            <FieldLabel required>{t("Departure", "รอบรถออก")}</FieldLabel>
            <select
              required
              value={choice.slot}
              onChange={(e) => update({ slot: e.target.value as Slot })}
            >
              {slots.map((slot) => {
                const times = rowTimes(slot, tour);
                const closed =
                  choice.date === minDate &&
                  slots.indexOf(slot) < slots.indexOf(firstSlot);
                return (
                  <option key={slot} value={slot} disabled={closed}>
                    {times.departureTime}
                    {!airport && " – " + times.returnTime}
                    {closed ? t(" (closed)", " (ปิดรับ)") : ""}
                  </option>
                );
              })}
            </select>
          </label>
        </div>
        <label className="tt-box">
          <FieldLabel required={!airport}>
            {t("Pickup point", "จุดรับ")}
          </FieldLabel>
          <select
            disabled={airport}
            required={!airport}
            value={pickupItem?.id ?? ""}
            onChange={(e) => {
              const item = pickups.find((p) => p.id === e.target.value);
              if (item) update({ pickupId: item.id, extra: item.extra });
            }}
          >
            {!pickupItem && (
              <option value="" disabled>
                {t("Choose a pickup point", "เลือกจุดรับ")}
              </option>
            )}
            {pickups.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name[lang]}
                {item.extra && config.extraFare > 0
                  ? " + " + money(config.extraFare, lang)
                  : ""}
              </option>
            ))}
          </select>
        </label>
        {isHotel && (
          <TextField
            id="tt-hotel-address"
            required
            fullWidth
            value={hotelAddress}
            label={
              airport
                ? t("Bangkok hotel name and address", "ชื่อและที่อยู่โรงแรมในกรุงเทพฯ")
                : t(
                    "Bangkok hotel or pickup address",
                    "โรงแรมหรือที่อยู่จุดรับในกรุงเทพฯ",
                  )
            }
            onChange={(e) => onAddress(e.target.value)}
            slotProps={{ htmlInput: { minLength: 3, maxLength: 200 } }}
            helperText={t(
              "Pickup anywhere in Bangkok is free.",
              "รับทุกจุดในกรุงเทพฯ โดยไม่มีค่ารับเพิ่ม",
            )}
          />
        )}
        <People {...{ lang, choice, update }} compact />
        <small>
          {t("Each adult and child uses one seat.", "ผู้ใหญ่และเด็กนับคนละหนึ่งที่นั่ง")}
          {t(` Up to ${capacity} per car.`, ` สูงสุด ${capacity} คนต่อคัน`)}
        </small>
        {airport && (
          <label className="tt-box">
            {t(
              "Large suitcases (max 2 per car)",
              "กระเป๋าเดินทางใบใหญ่ (สูงสุด 2 ใบต่อคัน)",
            )}
            <select
              name="largeBags"
              value={choice.largeBags ?? 0}
              onChange={(event) =>
                update({ largeBags: Number(event.target.value) })
              }
            >
              {largeBagCounts.map((n) => (
                <option key={n} value={n}>
                  {n} {t(n === 1 ? "suitcase" : "suitcases", "ใบ")}
                </option>
              ))}
            </select>
          </label>
        )}
        {choice.count > capacity ? (
          <Alert severity="warning">
            {t(
              `This tour allows up to ${capacity} per car. For a larger group, contact our team.`,
              `ทัวร์นี้รองรับได้ไม่เกิน ${capacity} คนต่อคัน สำหรับกลุ่มใหญ่ให้ติดต่อเจ้าหน้าที่`,
            )}
          </Alert>
        ) : (
          <>
            <h3>
              {quote
                ? t("Your quote", "ราคาที่ตรวจแล้ว")
                : t("Estimated fare", "ราคาโดยประมาณ")}
            </h3>
            <Breakdown
              fare={fare}
              lang={lang}
              days={days}
              usdRate={usdRate}
              pickupPercent={pickupPaymentPercent}
            />
            {quote && <QuoteInfo quote={quote} lang={lang} />}
          </>
        )}
      </div>
      <Included lang={lang} tour={tour} />
      <p className="tt-note">
        {t(
          "Check Notifications on your travel day for a reminder.",
          "ดูการเตือนวันเดินทางได้ในกล่องแจ้งเตือน",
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
  pickups,
  usdRate,
}: {
  usdRate?: number;
  choice: Choice | Booking;
  tour: Tour;
  lang: number;
  price: Booking | Quote;
  pickups?: Pickup[];
}) {
  const t = tr(lang);
  const planName =
    price.planName?.[lang] ??
    tour?.plans?.find((p) => p.id === choice.planId)?.name[lang];
  const hotel = (price.pickupId ?? choice.pickupId) === "hotel";
  const bags = price.largeBags ?? choice.largeBags;
  return (
    <>
      <h3>
        {("tourName" in choice && choice.tourName?.[lang]) ||
          tour?.name[lang] ||
          t("Your trip", "ทริปของคุณ")}
      </h3>
      <p className="tt-summary">
        {travelDates(choice.date, choice.days ?? 1, lang)} · {choice.count}{" "}
        {t(choice.count === 1 ? "traveller" : "travellers", "คน")} (
        {t("children", "เด็ก")} {choice.children})
        {bags !== undefined && (
          <>
            {" "}
            · {t("Large suitcases", "กระเป๋าเดินทางใบใหญ่")} {bags}
            {t("", " ใบ")}
          </>
        )}
      </p>
      {planName && (
        <p>
          {t("Itinerary", "กำหนดการ")} · {planName}
        </p>
      )}
      <Meeting
        airport={tour?.kind === "airport"}
        hotelAddress={
          hotel
            ? (price.pickupAddress ?? price.pickup?.[lang] ?? "")
            : undefined
        }
        lang={lang}
        stop={pickup(
          choice.extra,
          lang,
          pickups?.find((p) => p.id === (price.pickupId ?? choice.pickupId)),
          price,
        )}
        times={price}
      />
      <Breakdown
        lang={lang}
        fare={price}
        days={choice.days}
        usdRate={usdRate}
        pickupPercent={
          "status" in choice
            ? choice.status === "CONFIRMED"
              ? choice.pickupPaymentPercent
              : undefined
            : pickupPaymentPercent
        }
      />
    </>
  );
}
export function Checkout({
  lang,
  tour,
  emailLive,
  usdRate,
  pickups,
  choice,
  quote,
  contact,
  setContact,
  busy,
  submit,
}: {
  lang: number;
  tour: Tour;
  emailLive?: boolean;
  usdRate?: number;
  pickups?: Pickup[];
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
      <Summary
        choice={choice}
        tour={tour}
        lang={lang}
        price={quote}
        pickups={pickups}
        usdRate={usdRate}
      />
      <QuoteInfo lang={lang} quote={quote} />
      <Included lang={lang} tour={tour} />
      <h3>{t("Contact details", "ข้อมูลติดต่อ")}</h3>
      <p className="tt-note">
        {t(
          "We use your contact details to manage your trip. We group bookings by email to review booking history and improve our tours.",
          "เราใช้ข้อมูลติดต่อเพื่อดูแลทริป และจัดกลุ่มการจองตามอีเมลเพื่อดูประวัติการจองและปรับปรุงบริการทัวร์",
        )}
      </p>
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
              : emailLive
                ? t(
                    "We’ll use this address for your booking and trip updates.",
                    "ใช้อีเมลนี้เพื่อยืนยันการจองและรับข่าวสารเกี่ยวกับทริปของคุณ",
                  )
                : t(
                    "Use this email to identify your booking. Check Notifications for trip details. No email will be sent.",
                    "ใช้อีเมลนี้เพื่อระบุการจอง โปรดดูรายละเอียดทริปในกล่องแจ้งเตือน ระบบจะไม่ส่งอีเมล",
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
          <FieldLabel required>
            {t("Notification language", "ภาษาที่รับแจ้งเตือน")}
          </FieldLabel>
          <select
            required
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
            "I agree to the trip terms and understand that itineraries are approximate.",
            "ฉันยอมรับเงื่อนไขทริปและเข้าใจว่ากำหนดการเดินทางเป็นเวลาโดยประมาณ",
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
  latest,
  config,
  usdRate,
  tour,
  lang,
  pickups,
  onChat,
  onUpdate,
}: {
  row: Booking;
  latest?: Notice;
  config: Config;
  usdRate?: number;
  tour: Tour;
  lang: number;
  pickups?: Pickup[];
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
      {latest && (
        <Alert role="status" severity="info" className="tt-noprint">
          <strong>{latest.heading}</strong>
          <br />
          {latest.body}
        </Alert>
      )}
      <Summary
        choice={row}
        tour={tour}
        lang={lang}
        price={row}
        pickups={pickups}
        usdRate={usdRate}
      />
      {confirmed && (
        <>
          <p>
            <b>{t("Payment pending", "ยังไม่ได้ชำระเงิน")}</b> ·{" "}
            {t("No online payment was collected.", "ระบบไม่ได้เรียกเก็บเงินออนไลน์")}
          </p>
          <Exclusions lang={lang} tour={tour} />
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
      <ContactPhones config={config} lang={lang} />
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
