"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
} from "@mui/material";
import {
  CalendarDays,
  CarFront,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
} from "lucide-react";
import { AdminTable } from "./AdminTable";
import { api, useAdmin, useResource, useSave, type Translate } from "./client";
import { today } from "../trips";
import { pickupDue, pickupPaymentPercent } from "../fares";
import {
  tourTimes,
  tourSlots,
  type CatalogTour,
  type TourSlot,
} from "../tour-catalog";
import { pickupIdFor, type Pickup } from "../master-data";
import {
  bangkokTime,
  calendarDate,
  dayAfter,
  largeBagCounts,
  money,
  travelDates,
  type Booking,
  type Quote,
} from "../passenger/model";

type Row = Booking & {
  name: string;
  email: string;
  phone: string;
  changeReason?: string;
  cancellationReason?: string;
  scheduleVersion: number;
  channel: "WEB" | "ADMIN";
  pickup: string[];
};
type Tour = Pick<
  CatalogTour,
  | "name"
  | "active"
  | "maxPassengers"
  | "departures"
  | "durationMinutes"
  | "minDays"
  | "plans"
  | "kind"
>;
type Round = { date: string; trip: number; slot: TourSlot };
type Block = {
  id: string;
  date: string;
  trip?: number;
  kind: "shared" | "maintenance";
  start: string;
  end: string;
};
type Resources = {
  rows: Row[];
  tours: Tour[];
  pickups: Pickup[];
  blocks: Block[];
  closures: (Round & { id: string })[];
};
type Refresh = () => Promise<void>;
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};

function Day({ date = dayAfter(today()) }: { date?: string }) {
  const { t, lang } = useAdmin();
  const [value, setValue] = useState(date);
  return (
    <TextField
      type="date"
      name="date"
      required
      label={t("Travel date", "วันเดินทาง")}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today() } }}
      helperText={value ? calendarDate(value, lang) : " "}
    />
  );
}
function TourSelect({
  tours,
  onSelect,
}: {
  tours: Tour[];
  onSelect: (i: number) => void;
}) {
  const { t, lang } = useAdmin();
  const first = tours.findIndex((item) => item.active);
  return (
    <TextField
      required
      name="trip"
      select
      label={t("Tour", "ทัวร์")}
      defaultValue={first < 0 ? "" : first}
      onChange={(e) => onSelect(Number(e.target.value))}
    >
      {tours.map((tour, i) => (
        <MenuItem key={i} value={i} disabled={!tour.active}>
          {tour.name[lang]}
        </MenuItem>
      ))}
    </TextField>
  );
}
function TimeSelect({ slot, tour }: { slot?: TourSlot; tour?: Tour }) {
  const { t } = useAdmin();
  const slots = tourSlots(tour);
  return (
    <TextField
      name="slot"
      select
      required
      slotProps={{ select: { native: true } }}
      label={t("Departure", "รอบรถออก")}
      defaultValue={slot && slots.includes(slot) ? slot : slots[0]}
    >
      {slots.map((key) => {
        const { departureTime, returnTime } = tourTimes(key, tour);
        return (
          <option key={key} value={key}>
            {departureTime}
            {tour?.kind !== "airport" && " – " + returnTime}
          </option>
        );
      })}
    </TextField>
  );
}
function pickupFields(
  pickups: Pickup[],
  tour: Tour | undefined,
  data: ReturnType<typeof fields>,
) {
  const point = pickups.find((item) => item.id === data.pickupId);
  if (!point || (tour?.kind === "airport" && point.id !== "hotel"))
    throw Error("INVALID");
  if (point.id !== "hotel")
    return { pickupId: point.id, extra: !point.bangkok && point.extra };
  const pickupAddress = String(data.pickupAddress ?? "").trim();
  if (pickupAddress.length < 3 || pickupAddress.length > 200)
    throw Error("INVALID");
  return { pickupId: point.id, pickupAddress, extra: false };
}
function PickupSelect({
  pickups,
  tour,
  row,
}: {
  pickups: Pickup[];
  tour?: Tour;
  row?: Row;
}) {
  const { t, lang } = useAdmin();
  const choices =
    tour?.kind === "airport"
      ? pickups.filter((item) => item.id === "hotel")
      : pickups;
  const previousId = row ? pickupIdFor(row) : undefined;
  const [selected, setSelected] = useState(previousId ?? choices[0]?.id ?? "");
  const current = choices.find((option) => option.id === selected);
  return (
    <>
      <TextField
        name="pickupId"
        select
        required
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
        label={t("Pickup point", "จุดรับ")}
        value={current?.id ?? ""}
        onChange={(event) => setSelected(event.target.value)}
        helperText={
          !choices.length
            ? t(
                "Enable a suitable pickup in Master data.",
                "เปิดใช้จุดรับสำหรับบริการนี้ที่เมนูข้อมูลหลัก",
              )
            : !current
              ? t(
                  "This pickup is no longer available. Select another point.",
                  "จุดรับเดิมปิดใช้งานแล้ว โปรดเลือกจุดรับใหม่",
                )
              : !current.bangkok && current.extra
                ? t("Extra pickup fee applies.", "จุดรับนี้มีค่ารับพิเศษ")
                : undefined
        }
      >
        {!current && (
          <option value="" disabled>
            {t("Choose a pickup", "เลือกจุดรับ")}
          </option>
        )}
        {choices.map((point) => (
          <option key={point.id} value={point.id}>
            {point.name[lang]}
          </option>
        ))}
      </TextField>
      {current?.id === "hotel" && (
        <TextField
          required
          name="pickupAddress"
          label={t("Bangkok hotel and address", "โรงแรมและที่อยู่ในกรุงเทพฯ")}
          defaultValue={row?.pickupAddress ?? ""}
          slotProps={{ htmlInput: { minLength: 3, maxLength: 200 } }}
          helperText={t("Bangkok pickup is free.", "รับในกรุงเทพฯ ฟรี")}
        />
      )}
    </>
  );
}

function bookingColumns(t: Translate) {
  return {
    ref: t("Booking ref", "เลขที่จอง"),
    customer: t("Customer", "ลูกค้า"),
    tour: t("Tour", "ทัวร์"),
    pickup: t("Pickup date & time", "วันและเวลารับ"),
    total: t("Total", "ยอดสุทธิ"),
    status: t("Status", "สถานะ"),
    actions: t("Actions", "จัดการ"),
  };
}

function Reservation({
  row,
  columns,
  tours,
  pickups,
  refresh,
}: {
  row: Row;
  columns: ReturnType<typeof bookingColumns>;
  tours: Tour[];
  pickups: Pickup[];
  refresh: Refresh;
}) {
  const { t, lang, notify } = useAdmin();
  const { save, busy } = useSave(refresh, "trips");
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"reschedule" | "cancel" | null>(null);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState<{ total: number } | null>(null);
  const [key, setKey] = useState("");
  const confirmed = row.status === "CONFIRMED";
  async function move(e: FormEvent<HTMLFormElement>) {
    const data = fields(e);
    const token = key || crypto.randomUUID();
    setKey(token);
    setPending(true);
    try {
      await api(
        "reschedule",
        {
          ref: row.ref,
          date: data.date,
          slot: data.slot,
          ...pickupFields(pickups, tours[row.trip], data),
          key: token,
          acceptedTotal: revision?.total,
        },
        "trips",
      );
      setMode(null);
      await refresh();
      notify();
    } catch (error) {
      if (error instanceof Error && error.message === "PRICE_CHANGED") {
        const { data } = error as Error & { data: { total: number } };
        setRevision(data);
      } else notify(error);
    } finally {
      setPending(false);
    }
  }
  const requested =
    row.changeRequested === "cancel"
      ? t("Cancellation requested", "ขอยกเลิก")
      : t("Change requested", "ขอเลื่อนวัน");
  const toggleLabel = open ? t("Hide", "ย่อ") : t("Details", "รายละเอียด");
  const detailId = "booking-" + row.ref;
  // Keep an active form mounted when its row is collapsed so edits and
  // revised price confirmations stay paired with the original input values.
  const details = (open || mode) && (
    <Stack component="article" spacing={2}>
      <div className="booking-overview">
        <div>
          <b>{t("Pickup point", "จุดรับ")}</b>
          <p>
            {row.pickup[lang]}
            {row.pickupAddress &&
              row.pickupAddress !== row.pickup[lang] &&
              " · " + row.pickupAddress}
          </p>
          {row.planName?.[lang] && <p>{row.planName[lang]}</p>}
          <p>
            {row.days && row.days > 1 && row.days + t(" days · ", " วัน · ")}
            {row.count} {t(row.count === 1 ? "traveller" : "travellers", "คน")}{" "}
            · {t("Children", "เด็ก")} {row.children}
          </p>
          {row.largeBags !== undefined && (
            <p>
              {t("Large suitcases", "กระเป๋าเดินทางใบใหญ่")} · {row.largeBags}
            </p>
          )}
        </div>
        <div>
          <b>{t("Contact details", "ข้อมูลติดต่อ")}</b>
          <p>{row.email || "—"}</p>
          {row.phone && <p>{row.phone}</p>}
          <small>
            {row.channel} · {row.locale === "th-TH" ? "TH" : "EN"}
          </small>
        </div>
        <div className="booking-payment">
          <b>{t("Payment", "การชำระเงิน")}</b>
          <small>
            {t("Subtotal", "ยอดก่อนลด")} {money(row.subtotal, lang)} ·{" "}
            {t("Discount", "ส่วนลด")} {money(row.discountAmount, lang)}
          </small>
          {confirmed && <small>{t("Payment pending", "ยังไม่ได้ชำระเงิน")}</small>}
          {confirmed && row.pickupPaymentPercent !== undefined && (
            <p>
              {t("Due at pickup", "ชำระเมื่อไปรับ")} ({row.pickupPaymentPercent}%)
              · {money(pickupDue(row.total, row.pickupPaymentPercent), lang)}
            </p>
          )}
        </div>
      </div>
      {row.changeRequested && row.changeReason && (
        <div className="preview">
          {t("Request reason", "เหตุผลที่ขอเปลี่ยนแปลง")} · {row.changeReason}
        </div>
      )}
      {row.cancellationReason && (
        <p>
          {t("Cancellation reason", "เหตุผลที่ยกเลิก")} · {row.cancellationReason}
        </p>
      )}
      {confirmed && !mode && (
        <div className="actions booking-actions">
          <Button disabled={busy} onClick={() => setMode("reschedule")}>
            {t("Change trip", "เปลี่ยนวันหรือจุดรับ")}
          </Button>
          <Button
            disabled={busy}
            onClick={() => setMode("cancel")}
            color="error"
          >
            {t("Cancel booking", "ยกเลิกการจอง")}
          </Button>
          {row.changeRequested && (
            <Button
              disabled={busy}
              onClick={() => save("decline", { ref: row.ref })}
            >
              {t("Decline request", "ปฏิเสธคำขอ")}
            </Button>
          )}
        </div>
      )}
      {mode === "cancel" && (
        <form
          onSubmit={async (e) => {
            const { reason } = fields(e);
            if (await save("cancel", { ref: row.ref, reason })) setMode(null);
          }}
        >
          <TextField
            required
            name="reason"
            fullWidth
            label={t("Cancellation reason", "เหตุผลที่ยกเลิก")}
            slotProps={{ htmlInput: { maxLength: 1000, pattern: ".*\\S.*" } }}
            defaultValue={
              row.changeRequested === "cancel" ? row.changeReason : ""
            }
          />
          <p>
            {t(
              "This will release the car and notify the passenger.",
              "ระบบจะคืนรถเข้าตารางและแจ้งผู้โดยสาร",
            )}
          </p>
          <div className="actions">
            <Button
              disabled={busy}
              type="submit"
              variant="contained"
              color="error"
            >
              {t("Confirm cancellation", "ยืนยันการยกเลิก")}
            </Button>
            <Button disabled={busy} onClick={() => setMode(null)}>
              {t("Go back", "ย้อนกลับ")}
            </Button>
          </div>
        </form>
      )}
      {mode === "reschedule" && (
        <form
          onSubmit={move}
          onChange={() => {
            setRevision(null);
            setKey("");
          }}
        >
          <div className="row">
            <Day date={row.date} />
            <TimeSelect slot={row.slot} tour={tours[row.trip]} />
            <PickupSelect pickups={pickups} row={row} tour={tours[row.trip]} />
          </div>
          {revision && (
            <Alert severity="warning">
              {t(
                "Confirm the revised total with the guest first.",
                "กรุณาตกลงยอดใหม่กับผู้โดยสารก่อน",
              )}{" "}
              {money(row.total, lang)} → {money(revision.total, lang)}
            </Alert>
          )}
          <div className="actions">
            <Button disabled={pending} type="submit" variant="contained">
              {revision
                ? t("Confirm new total", "ยืนยันยอดใหม่")
                : t("Save changes", "บันทึกการเปลี่ยนแปลง")}
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                setMode(null);
                setRevision(null);
                setKey("");
              }}
            >
              {t("Go back", "ย้อนกลับ")}
            </Button>
          </div>
        </form>
      )}
    </Stack>
  );
  return (
    <>
      <tr>
        <th scope="row" data-label={columns.ref}>
          {row.ref}
        </th>
        <td data-label={columns.customer}>{row.name || "—"}</td>
        <td data-label={columns.tour}>
          {row.tourName?.[lang] || tours[row.trip]?.name[lang]}
        </td>
        <td data-label={columns.pickup}>
          <time dateTime={row.date}>
            {travelDates(row.date, row.days ?? 1, lang)}
          </time>
          <small className="tt-subline">{row.meetTime}</small>
        </td>
        <td data-label={columns.total}>
          <strong>{money(row.total, lang)}</strong>
        </td>
        <td data-label={columns.status}>
          <div className="pills">
            <span
              className="tt-status"
              data-tone={confirmed ? undefined : "neutral"}
            >
              {confirmed
                ? t("Confirmed", "ยืนยันแล้ว")
                : t("Cancelled", "ยกเลิกแล้ว")}
            </span>
            {row.changeRequested && (
              <span className="tt-status" data-tone="warning">
                {requested}
              </span>
            )}
          </div>
        </td>
        <td data-label={columns.actions}>
          <Button
            size="small"
            aria-expanded={open}
            aria-controls={details ? detailId : undefined}
            aria-label={toggleLabel + " · " + row.ref}
            startIcon={
              open ? <ChevronUp size={16} /> : <ChevronDown size={16} />
            }
            onClick={() => setOpen(!open)}
          >
            {toggleLabel}
          </Button>
        </td>
      </tr>
      {details && (
        <tr
          className="tt-detail"
          id={detailId}
          style={open ? undefined : { display: "none" }}
        >
          <td colSpan={Object.keys(columns).length}>{details}</td>
        </tr>
      )}
    </>
  );
}

function ManualBooking({
  tours,
  pickups,
  refresh,
}: {
  tours: Tour[];
  pickups: Pickup[];
  refresh: Refresh;
}) {
  const { lang, t, notify } = useAdmin();
  const [quote, setQuote] = useState<(Quote & { key: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState("");
  const [alternative, setAlternative] = useState("");
  const [revision, setRevision] = useState(0);
  const [trip, selectTour] = useState(() => tours.findIndex((t) => t.active));
  const tour = tours[trip];
  const capacity = tour?.maxPassengers ?? 4;
  const airport = tour?.kind === "airport";
  const minDays = airport ? 1 : (tour?.minDays ?? 1);
  async function submit(e: FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const data = fields(e);
    setBusy(true);
    setRef("");
    setAlternative("");
    try {
      if (!quote) {
        const result = await api<
          Quote & {
            available: boolean;
            status: string;
            alternativeDate?: string;
          }
        >(
          "adminQuote",
          {
            trip: Number(data.trip),
            date: data.date,
            count: Number(data.adults) + Number(data.children),
            children: Number(data.children),
            largeBags: airport ? Number(data.largeBags) : undefined,
            ...pickupFields(pickups, tour, data),
            days: airport ? 1 : Number(data.days ?? minDays),
            ...(data.planId && !airport ? { planId: data.planId } : {}),
            slot: data.slot,
            service: "private",
          },
          "trips",
        );
        if (!result.available) {
          setAlternative(result.alternativeDate || "");
          throw Error(result.status);
        }
        setQuote({ ...result, key: crypto.randomUUID() });
      } else {
        const booking = await api<{ ref: string }>(
          "adminBook",
          {
            quoteId: quote.quoteId,
            key: quote.key,
            name: data.name,
            email: data.email,
            phone: data.phone,
            locale: Number(data.locale),
            accepted: data.accepted === "on",
          },
          "trips",
        );
        setRef(booking.ref);
        setQuote(null);
        form.reset();
        selectTour(tours.findIndex((t) => t.active));
        setRevision((v) => v + 1);
        await refresh();
      }
    } catch (error) {
      if (
        error instanceof Error &&
        ["QUOTE_EXPIRED", "CLOSED", "SOLD_OUT", "PRICE_CHANGED"].includes(
          error.message,
        )
      )
        setQuote(null);
      notify(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel" key={revision} onSubmit={submit}>
      <h2>{t("New private booking", "จองรถเหมาส่วนตัว")}</h2>
      <p>
        {t(
          `Up to ${capacity} passengers. Staff bookings use the regular fare.`,
          `ผู้โดยสารสูงสุด ${capacity} คน การจองโดยเจ้าหน้าที่ใช้ราคาปกติ`,
        )}
      </p>
      <small>
        {t(
          "Expressway tolls, tollway charges and parking are excluded.",
          "ราคาไม่รวมค่าทางด่วน ค่าทางยกระดับโทลล์เวย์ และค่าจอดรถ",
        )}
      </small>
      {ref && (
        <Alert severity="success">
          {t("Booking confirmed", "ยืนยันการจองแล้ว")} · {ref}
        </Alert>
      )}
      {alternative && (
        <Alert severity="warning">
          {t("Next available date", "วันถัดไปที่รถว่าง")} ·{" "}
          {calendarDate(alternative, lang)}
        </Alert>
      )}
      <fieldset
        disabled={!!quote || busy}
        inert={!!quote || busy}
        style={{
          border: 0,
          padding: 0,
          margin: 0,
          minWidth: 0,
          display: "grid",
          gap: 16,
        }}
      >
        <div className="row">
          <TourSelect tours={tours} onSelect={selectTour} />
          <Day />
        </div>
        <div key={trip} className="row">
          <TimeSelect tour={tour} />
          {!airport && (
            <TextField
              select
              slotProps={{ select: { native: true } }}
              name="days"
              label={t("Days", "จำนวนวัน")}
              defaultValue={minDays}
            >
              {Array.from({ length: 8 - minDays }, (_, i) => (
                <option key={i} value={minDays + i}>
                  {minDays + i}
                </option>
              ))}
            </TextField>
          )}
          {!airport && !!tour?.plans?.length && (
            <TextField
              select
              name="planId"
              slotProps={{
                select: { native: true },
                inputLabel: { shrink: true },
              }}
              label={t("Itinerary", "แผนการเดินทาง")}
              defaultValue=""
            >
              <option value="">{t("Main itinerary", "แผนหลัก")}</option>
              {tour.plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name[lang]}
                </option>
              ))}
            </TextField>
          )}
          <PickupSelect pickups={pickups} tour={tour} />
        </div>
        <div className="row">
          <TextField
            type="number"
            name="adults"
            required
            defaultValue={1}
            label={t("Adults", "ผู้ใหญ่")}
            slotProps={{ htmlInput: { min: 1, max: capacity } }}
          />
          <TextField
            type="number"
            name="children"
            required
            defaultValue={0}
            label={t("Children", "เด็ก")}
            slotProps={{ htmlInput: { min: 0, max: capacity - 1 } }}
          />
          {airport && (
            <TextField
              select
              name="largeBags"
              slotProps={{ select: { native: true } }}
              label={t("Large suitcases (max 2)", "กระเป๋าใบใหญ่ (สูงสุด 2 ใบ)")}
              defaultValue={0}
            >
              {largeBagCounts.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </TextField>
          )}
        </div>
      </fieldset>
      {quote && (
        <>
          <div className="preview">
            {quote.pickup?.[lang] && (
              <p>
                {t("Pickup point", "จุดรับ")} · {quote.pickup[lang]}
                {quote.pickupAddress && " · " + quote.pickupAddress}
              </p>
            )}
            {quote.planName?.[lang] && <p>{quote.planName[lang]}</p>}
            {quote.largeBags !== undefined && (
              <p>
                {t("Large suitcases", "กระเป๋าเดินทางใบใหญ่")} · {quote.largeBags}
              </p>
            )}
            {t("Car", "ค่ารถ")} {money(quote.baseFare, lang)} +{" "}
            {t("Pickup", "ค่ารับเพิ่ม")} {money(quote.pickupFee, lang)}
            <h3>
              {t("Total", "ยอดสุทธิ")} · {money(quote.total, lang)}
            </h3>
            <p>
              {t("Due at pickup", "ชำระเมื่อไปรับ")} ({pickupPaymentPercent}%) ·{" "}
              {money(pickupDue(quote.total), lang)}
            </p>
            <p>
              {t(
                "Expressway tolls, tollway charges and parking are excluded.",
                "ราคาไม่รวมค่าทางด่วน ค่าทางยกระดับโทลล์เวย์ และค่าจอดรถ",
              )}
            </p>
            <small>
              {t("Valid until", "ใช้ได้ถึง")} {bangkokTime(quote.expiresAt, lang)}{" "}
              · {t("Bangkok time", "เวลาไทย")}
            </small>
          </div>
          <div className="row">
            <TextField
              name="name"
              label={t("Contact name", "ชื่อผู้ติดต่อ")}
              required
            />
            <TextField
              name="email"
              type="email"
              label={t("Email", "อีเมล")}
              required
            />
          </div>
          <div className="row">
            <TextField
              name="phone"
              type="tel"
              label={t("Phone (optional)", "โทรศัพท์ (ไม่บังคับ)")}
            />
            <TextField
              select
              name="locale"
              required
              label={t("Passenger language", "ภาษาผู้โดยสาร")}
              defaultValue={0}
            >
              <MenuItem value={0}>English</MenuItem>
              <MenuItem value={1}>ไทย</MenuItem>
            </TextField>
          </div>
          <FormControlLabel
            control={<Checkbox name="accepted" required />}
            label={t(
              "The passenger accepts the fare and trip conditions.",
              "ผู้โดยสารยอมรับราคาและเงื่อนไขการเดินทางแล้ว",
            )}
          />
        </>
      )}
      <div className="actions">
        <Button disabled={busy} type="submit" variant="contained">
          {quote
            ? t("Confirm booking", "ยืนยันการจอง")
            : t("Check price and availability", "ตรวจราคาและรถว่าง")}
        </Button>
        {quote && (
          <Button disabled={busy} onClick={() => setQuote(null)}>
            {t("Edit trip", "แก้ไขทริป")}
          </Button>
        )}
      </div>
    </form>
  );
}

function Fleet({ data, refresh }: { data: Resources; refresh: Refresh }) {
  const { t, lang } = useAdmin();
  const { save, busy } = useSave(refresh, "trips");
  const { tours, blocks, closures } = data;
  const [selected, selectTrip] = useState(() =>
    tours.findIndex((t) => t.active),
  );
  const task = (value: string) =>
    value === "maintenance"
      ? t("Maintenance", "ปิดซ่อม")
      : t("Shared tour", "ทัวร์ร่วม");
  const assignments = data.rows.filter(
    (r) => r.status === "CONFIRMED" && r.date >= today(),
  );
  const upcoming = t("Upcoming bookings", "รายการจองล่วงหน้า");
  const closed = t("Closed departures", "รอบปิดรับจอง");
  const booking = t("Booking ref", "เลขที่จอง");
  const tour = t("Tour", "ทัวร์");
  const date = t("Date", "วันที่");
  const time = t("Time", "เวลา");
  const kind = t("Activity", "ประเภทงาน");
  const actions = t("Actions", "จัดการ");
  return (
    <>
      <section className="panel">
        <h2>{t("Car 1 · 4 seats", "รถคันที่ 1 · 4 ที่นั่ง")}</h2>
        <p>
          {t(
            "The same car serves all tours. Allow 15 minutes before and after private trips.",
            "ทุกทัวร์ใช้รถคันเดียวกัน เผื่อเวลาเตรียมรถก่อนและหลังทริปส่วนตัวด้านละ 15 นาที",
          )}
        </p>
        {assignments.length > 0 && (
          <details>
            <summary>
              {upcoming} ({assignments.length})
            </summary>
            <AdminTable title={upcoming} columns={[booking, tour, date, time]}>
              {assignments.map((row) => (
                <tr key={row.ref}>
                  <th scope="row" data-label={booking}>
                    {row.ref}
                  </th>
                  <td data-label={tour}>
                    {row.tourName?.[lang] || tours[row.trip]?.name[lang]}
                  </td>
                  <td data-label={date}>
                    {travelDates(row.date, row.days ?? 1, lang)}
                  </td>
                  <td data-label={time}>
                    {row.meetTime} – {row.returnTime}
                  </td>
                </tr>
              ))}
            </AdminTable>
          </details>
        )}
        {blocks.length > 0 && (
          <AdminTable
            title={t("Car reservations", "ช่วงเวลาที่จัดรถไว้")}
            columns={[kind, date, time, actions]}
          >
            {blocks.map((block) => (
              <tr key={block.id}>
                <th scope="row" data-label={kind}>
                  {task(block.kind)}
                  {block.trip !== undefined && (
                    <small className="tt-subline">
                      {tours[block.trip]?.name[lang]}
                    </small>
                  )}
                </th>
                <td data-label={date}>{calendarDate(block.date, lang)}</td>
                <td data-label={time}>
                  {block.start} – {block.end}
                </td>
                <td data-label={actions}>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => save("unblock", { id: block.id })}
                  >
                    {t("Release car", "คืนรถเข้าตาราง")}
                  </Button>
                </td>
              </tr>
            ))}
          </AdminTable>
        )}
        <form
          onSubmit={(e) => {
            const { date, start, end } = fields(e);
            save("block", {
              date,
              kind: "maintenance",
              start,
              end,
            });
          }}
        >
          <div className="row">
            <strong>{t("Schedule maintenance", "กำหนดช่วงปิดซ่อมรถ")}</strong>
            <Day />
          </div>
          <div className="row">
            <TextField
              type="time"
              name="start"
              required
              defaultValue="06:45"
              label={t("Start", "เริ่ม")}
            />
            <TextField
              type="time"
              name="end"
              required
              defaultValue="18:15"
              label={t("End", "สิ้นสุด")}
            />
            <Button type="submit" disabled={busy} variant="contained">
              {t("Allocate car", "จัดรถ")}
            </Button>
          </div>
        </form>
      </section>
      <section className="panel">
        <h2>{closed}</h2>
        <p>
          {t(
            "Closing a departure affects only that tour and time. Existing bookings must be moved or cancelled first.",
            "ปิดเฉพาะทัวร์และรอบที่เลือก ต้องเลื่อนหรือยกเลิกการจองเดิมก่อน",
          )}
        </p>
        {closures.length > 0 && (
          <AdminTable title={closed} columns={[tour, date, time, actions]}>
            {closures.map((item) => (
              <tr key={item.id}>
                <th scope="row" data-label={tour}>
                  {tours[item.trip]?.name[lang]}
                </th>
                <td data-label={date}>{calendarDate(item.date, lang)}</td>
                <td data-label={time}>
                  {tourTimes(item.slot, tours[item.trip]).departureTime}
                </td>
                <td data-label={actions}>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      save("departure", {
                        date: item.date,
                        slot: item.slot,
                        trip: item.trip,
                        closed: false,
                      })
                    }
                  >
                    {t("Reopen", "เปิดรับจอง")}
                  </Button>
                </td>
              </tr>
            ))}
          </AdminTable>
        )}
        <form
          onSubmit={(e) => {
            const { date, trip, slot } = fields(e);
            save("departure", { date, slot, trip: Number(trip), closed: true });
          }}
        >
          <div className="row">
            <TourSelect tours={tours} onSelect={selectTrip} />
            <Day />
            <TimeSelect key={selected} tour={tours[selected]} />
          </div>
          <Button type="submit" disabled={busy} variant="outlined">
            {t("Close departure", "ปิดรับจองรอบนี้")}
          </Button>
        </form>
      </section>
    </>
  );
}

export default function Operations() {
  const { t, lang } = useAdmin();
  const { data, refresh } = useResource<Resources>("adminList", "trips");
  const [tab, setTab] = useState("bookings");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  if (!data) return <CircularProgress />;
  const { rows, tours } = data;
  const pickups = data.pickups.filter((point) => point.active);
  const visible = rows.filter(
    (row) =>
      (filter === "all" ||
        (filter === "pending"
          ? !!row.changeRequested
          : row.status === filter)) &&
      [row.ref, row.name, row.email, row.date, tours[row.trip]?.name[lang]]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const awaiting = rows.filter((row) => row.changeRequested).length;
  const columns = bookingColumns(t);
  return (
    <>
      <Tabs
        value={tab}
        onChange={(_, value) => setTab(value)}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mb: 2 }}
      >
        <Tab
          value="bookings"
          icon={<CalendarDays size={17} />}
          iconPosition="start"
          label={t("Bookings", "รายการจอง")}
        />
        <Tab
          value="new"
          icon={<Plus size={17} />}
          iconPosition="start"
          label={t("New booking", "จองใหม่")}
        />
        <Tab
          value="fleet"
          icon={<CarFront size={17} />}
          iconPosition="start"
          label={t("Car & departures", "รถและรอบเดินทาง")}
        />
      </Tabs>
      <div
        className="row"
        style={{ justifyContent: "space-between", marginBottom: 16 }}
      >
        <small>
          {t("Bangkok time (UTC+7)", "เวลาไทย (UTC+7)")} ·{" "}
          {t("Pending requests", "คำขอรอดำเนินการ")} {awaiting}
        </small>
        <Button
          size="small"
          startIcon={<RefreshCw size={15} />}
          onClick={refresh}
        >
          {t("Refresh", "รีเฟรช")}
        </Button>
      </div>
      {tab === "bookings" && (
        <>
          <div className="panel">
            <div className="row">
              <TextField
                type="search"
                label={t("Search bookings", "ค้นหาการจอง")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <TextField
                select
                label={t("Show", "แสดง")}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <MenuItem value="all">
                  {t("All bookings", "รายการทั้งหมด")}
                </MenuItem>
                <MenuItem value="pending">
                  {t("Pending requests", "คำขอรอดำเนินการ")} ({awaiting})
                </MenuItem>
                <MenuItem value="CONFIRMED">
                  {t("Confirmed", "ยืนยันแล้ว")}
                </MenuItem>
                <MenuItem value="CANCELLED">
                  {t("Cancelled", "ยกเลิกแล้ว")}
                </MenuItem>
              </TextField>
            </div>
          </div>
          <AdminTable
            title={t("Bookings", "รายการจอง")}
            columns={Object.values(columns)}
            empty={
              visible.length
                ? undefined
                : t("No matching bookings.", "ไม่พบรายการจอง")
            }
          >
            {visible.map((row) => (
              <Reservation
                key={row.ref + row.scheduleVersion}
                row={row}
                columns={columns}
                tours={tours}
                pickups={pickups}
                refresh={refresh}
              />
            ))}
          </AdminTable>
        </>
      )}
      {tab === "new" && (
        <ManualBooking tours={tours} pickups={pickups} refresh={refresh} />
      )}
      {tab === "fleet" && <Fleet data={data} refresh={refresh} />}
    </>
  );
}
