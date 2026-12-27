"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Tab,
  Tabs,
  TextField,
} from "@mui/material";
import { CalendarDays, CarFront, Plus, RefreshCw } from "lucide-react";
import { api, useAdmin, useResource, useSave } from "./client";
import { today } from "../trips";
import {
  bangkokTime,
  calendarDate,
  dayAfter,
  money,
  pickup,
  type Booking,
  type Quote,
  type Slot,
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
type Tour = { name: string[]; active: boolean };
type Round = { date: string; trip: number; slot: Slot };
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
function TourSelect({ tours }: { tours: Tour[] }) {
  const { t, lang } = useAdmin();
  const first = tours.findIndex((item) => item.active);
  return (
    <TextField
      required
      name="trip"
      select
      label={t("Tour", "ทัวร์")}
      defaultValue={first < 0 ? "" : first}
    >
      {tours.map((tour, i) => (
        <MenuItem key={i} value={i} disabled={!tour.active}>
          {tour.name[lang]}
        </MenuItem>
      ))}
    </TextField>
  );
}
function TimeSelect({ slot = "morning" }: { slot?: Slot }) {
  const { t } = useAdmin();
  return (
    <TextField
      name="slot"
      select
      label={t("Departure", "รอบรถออก")}
      defaultValue={slot}
    >
      <MenuItem value="morning">07:30 – 18:00</MenuItem>
      <MenuItem value="late">08:30 – 19:00</MenuItem>
    </TextField>
  );
}
function PickupSelect({ extra = false }: { extra?: boolean }) {
  const { t, lang } = useAdmin();
  return (
    <TextField
      name="extra"
      select
      label={t("Pickup point", "จุดรับ")}
      defaultValue={+extra}
    >
      {[false, true].map((special) => (
        <MenuItem key={+special} value={+special}>
          {pickup(special, lang).name}
        </MenuItem>
      ))}
    </TextField>
  );
}

function Reservation({
  row,
  tours,
  refresh,
}: {
  row: Row;
  tours: Tour[];
  refresh: Refresh;
}) {
  const { t, lang, notify } = useAdmin();
  const { save, busy } = useSave(refresh, "trips");
  const [mode, setMode] = useState<"reschedule" | "cancel" | null>(null);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState<{ total: number } | null>(null);
  const [key, setKey] = useState("");
  const confirmed = row.status === "CONFIRMED";
  async function move(e: FormEvent<HTMLFormElement>) {
    const { date, slot, extra } = fields(e);
    const token = key || crypto.randomUUID();
    setKey(token);
    setPending(true);
    try {
      await api(
        "reschedule",
        {
          ref: row.ref,
          date,
          slot,
          extra: extra === "1",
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
  return (
    <article className="panel">
      <div className="row">
        <b>{row.ref}</b>
        <Chip
          size="small"
          color={confirmed ? "success" : "default"}
          label={
            confirmed ? t("Confirmed", "ยืนยันแล้ว") : t("Cancelled", "ยกเลิกแล้ว")
          }
        />
        {row.changeRequested && (
          <Chip size="small" color="warning" label={requested} />
        )}
        <small>
          {row.channel} · {row.locale === "th-TH" ? "TH" : "EN"}
        </small>
      </div>
      <div>
        <h3>
          {row.tourName?.[lang] || tours[row.trip]?.name[lang]} ·{" "}
          {money(row.total, lang)}
        </h3>
        <p>
          {calendarDate(row.date, lang)} · {row.meetTime} · {row.pickup[lang]}
        </p>
        <p>
          {row.count} {t("travellers", "คน")} · {t("Children", "เด็ก")}{" "}
          {row.children} · {t("Payment pending", "ยังไม่ได้ชำระเงิน")}
        </p>
      </div>
      <details>
        <summary>{row.name || t("Contact details", "ข้อมูลติดต่อ")}</summary>
        <p>
          {row.email} {row.phone && " · " + row.phone}
        </p>
        <small>
          {t("Subtotal", "ยอดก่อนลด")} {money(row.subtotal, lang)} ·{" "}
          {t("Discount", "ส่วนลด")} {money(row.discountAmount, lang)}
        </small>
      </details>
      {row.changeRequested && (
        <div className="preview">
          {requested}
          {row.changeReason && " · " + row.changeReason}
        </div>
      )}
      {row.cancellationReason && (
        <p>
          {t("Cancellation reason", "เหตุผลที่ยกเลิก")} · {row.cancellationReason}
        </p>
      )}
      {confirmed && !mode && (
        <div className="actions">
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
            <TimeSelect slot={row.slot} />
            <PickupSelect extra={row.extra} />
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
    </article>
  );
}

function ManualBooking({
  tours,
  refresh,
}: {
  tours: Tour[];
  refresh: Refresh;
}) {
  const { lang, t, notify } = useAdmin();
  const [quote, setQuote] = useState<(Quote & { key: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState("");
  const [alternative, setAlternative] = useState("");
  const [revision, setRevision] = useState(0);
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
            extra: data.extra === "1",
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
          "One 4-seat car. Staff bookings use the regular fare.",
          "รถ 4 ที่นั่ง 1 คัน การจองโดยเจ้าหน้าที่ใช้ราคาปกติ",
        )}
      </p>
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
          <TourSelect tours={tours} />
          <Day />
        </div>
        <div className="row">
          <TimeSelect />
          <PickupSelect />
        </div>
        <div className="row">
          <TextField
            type="number"
            name="adults"
            required
            defaultValue={1}
            label={t("Adults", "ผู้ใหญ่")}
            slotProps={{ htmlInput: { min: 1, max: 4 } }}
          />
          <TextField
            type="number"
            name="children"
            required
            defaultValue={0}
            label={t("Children", "เด็ก")}
            slotProps={{ htmlInput: { min: 0, max: 3 } }}
          />
        </div>
      </fieldset>
      {quote && (
        <>
          <div className="preview">
            {t("Car", "ค่ารถ")} {money(quote.baseFare, lang)} +{" "}
            {t("Pickup", "ค่ารับเพิ่ม")} {money(quote.pickupFee, lang)}
            <h3>
              {t("Total", "ยอดสุทธิ")} · {money(quote.total, lang)}
            </h3>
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
  const [kind, setKind] = useState("maintenance");
  const { tours, blocks, closures } = data;
  const task = (value: string) =>
    value === "maintenance"
      ? t("Maintenance", "ปิดซ่อม")
      : t("Shared tour", "ทัวร์ร่วม");
  const assignments = data.rows.filter(
    (r) => r.status === "CONFIRMED" && r.date >= today(),
  );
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
              {t("Upcoming bookings", "รายการจองล่วงหน้า")} ({assignments.length})
            </summary>
            {assignments.map((row) => (
              <p key={row.ref}>
                {calendarDate(row.date, lang)} · {row.meetTime} –{" "}
                {row.returnTime} · {row.ref}
              </p>
            ))}
          </details>
        )}
        {blocks.map((block) => (
          <div className="row" key={block.id}>
            <b>{task(block.kind)}</b>{" "}
            {block.trip !== undefined && tours[block.trip]?.name[lang]} ·{" "}
            {calendarDate(block.date, lang)} · {block.start} – {block.end}
            <Button
              disabled={busy}
              onClick={() => save("unblock", { id: block.id })}
            >
              {t("Release car", "คืนรถเข้าตาราง")}
            </Button>
          </div>
        ))}
        <form
          onSubmit={(e) => {
            const { date, start, end, trip } = fields(e);
            save("block", {
              date,
              kind,
              start,
              end,
              ...(kind === "shared" ? { trip: Number(trip) } : {}),
            });
          }}
        >
          <div className="row">
            <TextField
              select
              label={t("Use", "จัดรถสำหรับ")}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {["maintenance", "shared"].map((value) => (
                <MenuItem key={value} value={value}>
                  {task(value)}
                </MenuItem>
              ))}
            </TextField>
            {kind === "shared" && <TourSelect tours={tours} />}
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
        <h2>{t("Closed departures", "รอบปิดรับจอง")}</h2>
        <p>
          {t(
            "Closing a departure affects only that tour and time. Existing bookings must be moved or cancelled first.",
            "ปิดเฉพาะทัวร์และรอบที่เลือก ต้องเลื่อนหรือยกเลิกการจองเดิมก่อน",
          )}
        </p>
        {closures.map((item) => (
          <div className="row" key={item.id}>
            <b>{tours[item.trip]?.name[lang]}</b>{" "}
            {calendarDate(item.date, lang)} ·{" "}
            {item.slot === "late" ? "08:30" : "07:30"}
            <Button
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
          </div>
        ))}
        <form
          onSubmit={(e) => {
            const { date, trip, slot } = fields(e);
            save("departure", { date, slot, trip: Number(trip), closed: true });
          }}
        >
          <div className="row">
            <TourSelect tours={tours} />
            <Day />
            <TimeSelect />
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
          {!visible.length && (
            <p>{t("No matching bookings.", "ไม่พบรายการจอง")}</p>
          )}
          {visible.map((row) => (
            <Reservation
              key={row.ref + row.scheduleVersion}
              row={row}
              tours={tours}
              refresh={refresh}
            />
          ))}
        </>
      )}
      {tab === "new" && <ManualBooking tours={tours} refresh={refresh} />}
      {tab === "fleet" && <Fleet data={data} refresh={refresh} />}
    </>
  );
}
