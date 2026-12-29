"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  IconButton,
} from "@mui/material";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Globe2,
  Map,
  MessagesSquare,
  Star,
  Ticket,
  X,
} from "lucide-react";
import Inbox, { BookingHelp, useBookingNotices } from "../Inbox";
import Reviews from "../Reviews";
import PassengerChat from "../chat/PassengerChat";
import { defaultPickups } from "../master-data";
import SiteTheme from "../SiteTheme";
import {
  calendarDate,
  travelDates,
  firstDeparture,
  validSlot,
  money,
  request,
  tr,
  type Availability,
  type Booking,
  type Choice,
  type Config,
  type Contact,
  type Quote,
} from "./model";
import Explore from "./Explore";
import { Checkout, Detail, Receipt } from "./Booking";

type Panel =
  "" | "detail" | "review" | "done" | "list" | "notifications" | "reviews";
type Props = {
  initialConfig: Config;
  initialLang: number;
  initialTrip: number;
  initialPanel: string;
  initialDate: string;
  initialSlot: Choice["slot"];
  initialNow: number;
};
type Problem = {
  error: string;
  alternativeDate?: string;
  previousTotal?: number;
  total?: number;
};
const blankContact = (locale: number): Contact => ({
  name: "",
  email: "",
  phone: "",
  locale,
  accepted: false,
});

function problemText(problem: Problem, lang: number) {
  const t = tr(lang);
  const messages: Record<string, string> = {
    PICKUP_ADDRESS: t(
      "Enter your Bangkok hotel or pickup address (3–200 characters).",
      "ระบุชื่อโรงแรมหรือที่อยู่จุดรับในกรุงเทพฯ 3–200 ตัวอักษร",
    ),
    DATE: t(
      "Select your travel date to check the price.",
      "กรุณาเลือกวันเดินทางเพื่อเช็กราคา",
    ),
    CLOSED: t(
      "This departure is closed. Choose another date or departure.",
      "รอบนี้ปิดรับแล้ว โปรดเลือกวันหรือรอบอื่น",
    ),
    SOLD_OUT: t(
      "No car is available for this departure. Choose another date.",
      "รอบนี้ไม่มีรถว่าง กรุณาเลือกวันใหม่",
    ),
    CAPACITY: t(
      "This group exceeds the tour’s passenger limit.",
      "จำนวนผู้เดินทางเกินที่ทัวร์นี้รองรับ",
    ),
    PRICE_PENDING: t("Ask our team for a quote.", "กรุณาสอบถามราคากับเจ้าหน้าที่"),
    QUOTE_EXPIRED: t(
      "Your quote has expired. Check the price again before booking.",
      "ใบเสนอราคาหมดอายุแล้ว กรุณาเช็กราคาใหม่ก่อนจอง",
    ),
    QUOTE_USED: t(
      "This quote has already been used. Check My trips.",
      "ใบเสนอราคานี้ถูกใช้แล้ว โปรดตรวจสอบการจองของฉัน",
    ),
    SESSION: t(
      "Your session has expired. Reload the page and check My trips.",
      "เซสชันหมดอายุ กรุณาโหลดหน้าใหม่และตรวจสอบการจองของฉัน",
    ),
    INVALID: t(
      "Please check your selections and contact details.",
      "กรุณาตรวจสอบตัวเลือกและข้อมูลติดต่อ",
    ),
    KEY_REUSED: t(
      "This request differs from an earlier one. Check My trips before starting over.",
      "ข้อมูลไม่ตรงกับคำขอเดิม กรุณาตรวจสอบการจองของฉันก่อนเริ่มใหม่",
    ),
    LIMIT: t(
      "Please wait a minute before trying again.",
      "กรุณารอสักครู่แล้วลองใหม่",
    ),
    UNCERTAIN: t(
      "We couldn’t verify the result. Retry with the same details to retrieve the original booking, or check My trips.",
      "ยังตรวจผลไม่ได้ ให้ลองอีกครั้งด้วยข้อมูลเดิมเพื่อเรียกผลการจอง หรือตรวจสอบการจองของฉัน",
    ),
    PRICE_CHANGED: t(
      "The fare or schedule changed. Check the trip details and price again.",
      "ราคาหรือรอบเดินทางเปลี่ยนไป โปรดตรวจสอบข้อมูลและเช็กราคาอีกครั้ง",
    ),
    CHAT_OFF: t(
      "Chat is temporarily closed. You can still explore and book private cars.",
      "แชตปิดชั่วคราว ยังเลือกทัวร์และจองรถเหมาได้",
    ),
  };
  return (
    messages[problem.error] ??
    t(
      "Couldn’t complete the request. Please try again.",
      "ทำรายการไม่ได้ กรุณาลองอีกครั้ง",
    )
  );
}

export default function Passenger({
  initialConfig,
  initialLang,
  initialTrip,
  initialPanel,
  initialDate,
  initialSlot,
  initialNow,
}: Props) {
  const [lang, setLang] = useState(initialLang);
  const [config, setConfig] = useState(initialConfig);
  const [usd, setUsd] = useState(false);
  const usdRate = usd ? config.usdRate : undefined;
  const [hotelAddress, setHotelAddress] = useState("");
  const [now, setNow] = useState(() => new Date(initialNow));
  const [selection, setChoice] = useState<Choice>({
    trip: initialTrip,
    date: initialDate,
    count: 2,
    children: 0,
    extra: false,
    slot: initialSlot,
  });
  const [panel, setPanel] = useState<Panel>(
    initialPanel === "list" ||
      initialPanel === "notifications" ||
      initialPanel === "reviews"
      ? initialPanel
      : ["detail", "booking"].includes(initialPanel)
        ? "detail"
        : "",
  );
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [guestReady, setGuestReady] = useState(false);
  const listRequest = useRef<Promise<Booking[] | null> | null>(null);
  const [receipt, setReceipt] = useState<Booking | null>(null);
  const [chat, setChat] = useState(initialPanel === "chat");
  const [unread, setUnread] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [key, setKey] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [contact, setContact] = useState<Contact>(blankContact(lang));
  const [retry, setRetry] = useState<
    (Contact & { key: string; quoteId: string }) | null
  >(null);
  const generation = useRef(0);
  const sending = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const t = tr(lang);
  const pickups = (config.pickups ?? defaultPickups).filter((p) => p.active);
  const tour = config.tours[selection.trip];
  const airport = tour?.kind === "airport";
  const pickupId = airport
    ? "hotel"
    : (selection.pickupId ?? quote?.pickupId ?? pickups[0]?.id);
  const pickupItem = pickups.find((p) => p.id === pickupId);
  const pickupAvailable = !!pickupItem;
  const first = firstDeparture(now, tour);
  const { minDate, slot: firstSlot } = first;
  const choice: Choice = {
    ...selection,
    slot: validSlot(selection, tour, first),
    largeBags: airport ? (selection.largeBags ?? 0) : undefined,
    days: airport
      ? 1
      : Math.max(tour?.minDays ?? 1, Math.min(selection.days ?? 1, 7)),
    planId: tour?.plans?.some((plan) => plan.id === selection.planId)
      ? selection.planId
      : undefined,
    pickupId,
    extra: pickupItem?.extra ?? false,
  };
  const openForBookings = tour?.active && !tour.archived;
  const privateOk = choice.count <= (tour?.maxPassengers ?? 4);
  const showChat = () => setChat(true);
  // The first list response establishes the guest cookie. Deep links and a
  // fast first click must share that request, including in React Strict Mode.
  const loadRows = useCallback((expectedRefs?: string[]) => {
    if (listRequest.current) return listRequest.current;
    const pending = request<{ rows?: Booking[] }>("list")
      .then((result) => {
        if (!result.rows) throw Error();
        // If access changed again while refreshing, wait for an explicit
        // My trips lookup instead of polling between two different sessions.
        const visibleRows =
          expectedRefs &&
          (result.rows.length !== expectedRefs.length ||
            result.rows.some((r) => !expectedRefs.includes(r.ref)))
            ? []
            : result.rows;
        setRows(visibleRows);
        setGuestReady(true);
        return visibleRows;
      })
      .catch(() => {
        setProblem({ error: "OFFLINE" });
        return null;
      })
      .finally(() => {
        listRequest.current = null;
      });
    listRequest.current = pending;
    return pending;
  }, []);
  const refs = rows?.map((row) => row.ref) ?? [];
  const inbox = useBookingNotices(lang, refs, (currentRefs) => {
    setRows(null);
    setReceipt(null);
    setGuestReady(false);
    const lostAccess = refs.some((ref) => !currentRefs.includes(ref));
    if (lostAccess) {
      generation.current++;
      setHotelAddress("");
      setContact(blankContact(lang));
      setQuote(null);
      setRetry(null);
      setKey("");
      setBusy(false);
    }
    setPanel((previous) =>
      previous === "done" || (lostAccess && previous === "review")
        ? "list"
        : previous,
    );
    void loadRows(currentRefs);
  });
  const hasBookings = guestReady && refs.length > 0;
  const inboxOpen = hasBookings && panel === "notifications";

  useEffect(() => {
    document.documentElement.lang = lang ? "th" : "en";
    document.cookie =
      "language=" +
      (lang ? "th" : "en") +
      ";Path=/;Max-Age=31536000;SameSite=Lax";
    const url = new URL(window.location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.delete("lang");
      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash,
      );
    }
  }, [lang]);
  useEffect(() => {
    let active = true;
    async function refresh() {
      if (document.hidden) return;
      const currentTime = new Date();
      setNow((old) =>
        Math.floor(+old / 60000) === Math.floor(+currentTime / 60000)
          ? old
          : currentTime,
      );
      try {
        const response = await fetch("/api/public", { cache: "no-store" });
        if (!response.ok) return;
        const current: Config = await response.json();
        if (active && !current.offline)
          setConfig((previous) =>
            current.version === previous.version &&
            current.offline === previous.offline &&
            current.emailLive === previous.emailLive &&
            current.emailUnavailable === previous.emailUnavailable &&
            current.usdRate === previous.usdRate &&
            current.usdDate === previous.usdDate &&
            current.discountEnabled === previous.discountEnabled
              ? previous
              : current,
          );
      } catch {
        /* The existing catalogue remains usable during a brief outage. */
      }
    }
    const start = window.setTimeout(() => {
      void loadRows();
      void refresh();
    }, 0);
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearTimeout(start);
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [loadRows]);
  useEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [panel]);
  useEffect(() => {
    if (problem && panel)
      content.current
        ?.querySelector<HTMLElement>(".tt-problem")
        ?.scrollIntoView({ block: "nearest" });
  }, [problem, panel]);
  function open(next: Panel) {
    if (sending.current) return;
    setProblem(null);
    setPanel(next);
    if (!next && initialPanel) {
      const url = new URL(window.location.href);
      for (const k of ["panel", "trip", "date"]) url.searchParams.delete(k);
      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash,
      );
    }
  }
  function list() {
    open("list");
    setRows(null);
    void loadRows();
  }
  async function showBooking(ref: string) {
    open("list");
    setRows(null);
    const refreshed = await loadRows();
    const row = refreshed && refreshed.find((r) => r.ref === ref);
    if (row) {
      setReceipt(row);
      setPanel((previous) => (previous === "list" ? "done" : previous));
    }
  }
  function update(change: Partial<Choice>) {
    generation.current++;
    setChoice((old) => ({
      ...old,
      pickupId: old.pickupId ?? pickupId,
      ...change,
    }));
    setQuote(null);
    setKey("");
    setRetry(null);
    setProblem(null);
    setBusy(false);
    setContact((old) => ({ ...old, accepted: false }));
  }
  function switchLanguage() {
    setLang(1 - lang);
  }
  const language = (
    <button
      className="tt-plain tt-language"
      type="button"
      aria-label={lang ? "English" : "ภาษาไทย"}
      onClick={switchLanguage}
    >
      <Globe2 size={18} />
      {lang ? "EN" : "TH"}
    </button>
  );
  function beginReview() {
    setContact((old) => ({
      ...old,
      locale: old.name || old.email ? old.locale : lang,
    }));
    open("review");
  }
  async function checkPrice(selected: Choice, advance = false) {
    const selectedPickup = pickups.find((p) => p.id === selected.pickupId);
    const hotel = selected.pickupId === "hotel";
    if (!selectedPickup) return;
    if (
      hotel &&
      (hotelAddress.trim().length < 3 || hotelAddress.trim().length > 200)
    ) {
      setProblem({ error: "PICKUP_ADDRESS" });
      content.current?.querySelector<HTMLElement>("#tt-hotel-address")?.focus();
      return;
    }
    if (!selected.date) {
      setProblem({ error: "DATE" });
      content.current?.querySelector<HTMLElement>(".tt-date")?.focus();
      return;
    }
    const token = ++generation.current;
    setBusy(true);
    setProblem(null);
    setQuote(null);
    try {
      if (!guestReady && !(await loadRows())) return;
      if (generation.current !== token) return;
      const answer = await request<Availability & Quote>("quote", {
        ...selected,
        pickupAddress: hotel ? hotelAddress.trim() : undefined,
        extra: selectedPickup?.extra ?? false,
        service: "private",
      });
      if (generation.current !== token) return;
      if (!answer.available || !answer.quoteId) {
        setProblem({
          error: answer.error || answer.status || "OFFLINE",
          alternativeDate: answer.alternativeDate,
        });
        return;
      }
      setQuote(
        hotel
          ? {
              ...answer,
              pickupAddress: answer.pickupAddress ?? hotelAddress.trim(),
            }
          : answer,
      );
      setKey(crypto.randomUUID());
      setRetry(null);
      if (advance) beginReview();
      else
        requestAnimationFrame(() =>
          content.current
            ?.querySelector(".tt-checked")
            ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
        );
    } catch {
      if (generation.current === token) setProblem({ error: "OFFLINE" });
    } finally {
      if (generation.current === token) setBusy(false);
    }
  }
  async function book() {
    if (!quote || sending.current || (!pickupAvailable && !retry)) return;
    const token = generation.current;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const payload = retry ?? { ...contact, key, quoteId: quote.quoteId };
    try {
      const result = await request<{ row?: Booking } & Problem>(
        "book",
        payload,
      );
      if (generation.current !== token) return;
      if (result.row?.ref && result.row.status === "CONFIRMED") {
        setReceipt(result.row);
        setRows((old) => [
          result.row!,
          ...(old ?? []).filter((r) => r.ref !== result.row!.ref),
        ]);
        setRetry(null);
        setQuote(null);
        setContact(blankContact(lang));
        setHotelAddress("");
        setPanel("done");
      } else if (result.error === "OFFLINE" || !result.error) {
        setRetry(payload);
        setProblem({ error: "UNCERTAIN" });
      } else {
        setRetry(null);
        setProblem(result);
        if (
          [
            "SOLD_OUT",
            "CLOSED",
            "PRICE_CHANGED",
            "QUOTE_EXPIRED",
            "QUOTE_USED",
            "KEY_REUSED",
          ].includes(result.error)
        ) {
          setQuote(null);
          setKey("");
          setPanel("detail");
          setContact((old) => ({ ...old, accepted: false }));
        }
      }
    } catch {
      if (generation.current !== token) return;
      setRetry(payload);
      setProblem({ error: "UNCERTAIN" });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const disabledChat = chat && !config.chat;
  const chatLabel = t("Chat with us", "แชตกับเรา");
  const tripsLabel = t("My trips", "การจองของฉัน");
  const back = panel === "review" || panel === "done";
  return (
    <SiteTheme lang={lang}>
      <div className="tt" id="top" lang={lang ? "th" : "en"}>
        <Explore
          {...{
            config,
            lang,
            choice,
            now,
            initialPanel,
            update,
            usdRate,
            setUsd,
          }}
          choose={(trip, slot) => {
            update({
              trip,
              slot,
              days: undefined,
              largeBags: undefined,
              planId: undefined,
              pickupId: selection.pickupId,
            });
            open("detail");
          }}
        >
          {(show) => (
            <header className="tt-header">
              <div className="tt-width tt-row">
                <a className="tt-logo" href="#top">
                  <Compass strokeWidth={2.1} size={33} />
                  <b>
                    TimeTour<span>BKK</span>
                  </b>
                </a>
                <nav>
                  <button
                    className="tt-plain tt-explore"
                    onClick={() => show(false)}
                  >
                    {t("Explore tours", "เลือกทัวร์")}
                  </button>
                  <button
                    className="tt-plain tt-map-nav"
                    onClick={() => show(true)}
                  >
                    <Map size={17} />
                    {t("Map", "แผนที่")}
                  </button>
                  <button
                    className="tt-plain tt-my-trips"
                    onClick={list}
                    aria-label={tripsLabel}
                  >
                    <Ticket size={19} />
                    <span>{tripsLabel}</span>
                  </button>
                  <button
                    className="tt-plain tt-reviews-nav"
                    onClick={() => open("reviews")}
                    aria-label={t("Reviews", "รีวิว")}
                  >
                    <Star size={18} />
                    <span>{t("Reviews", "รีวิว")}</span>
                  </button>
                </nav>
                <div className="tt-tools">
                  {hasBookings && (
                    <Inbox
                      {...inbox}
                      lang={lang}
                      open={inboxOpen}
                      onOpen={() => open("notifications")}
                      onClose={() => open("")}
                      onBooking={showBooking}
                      onChat={showChat}
                    />
                  )}
                  {language}
                </div>
              </div>
            </header>
          )}
        </Explore>
        {config.chat && (
          <button
            className="tt-plain tt-launch"
            aria-label={chatLabel}
            onClick={showChat}
          >
            <Badge color="error" variant="dot" invisible={!unread}>
              <MessagesSquare size={23} />
            </Badge>
            <span>{chatLabel}</span>
          </button>
        )}
      </div>
      <Dialog
        open={!!panel && !inboxOpen}
        fullWidth
        maxWidth={panel === "detail" || panel === "reviews" ? "md" : "sm"}
        onClose={() => {
          if (!busy) open("");
        }}
        aria-labelledby="tt-dialog-title"
        slotProps={{
          paper: { className: "tt tt-dialog", lang: lang ? "th" : "en" },
        }}
      >
        <div className="tt-dialog-head tt-row tt-noprint">
          <div>
            {back && (
              <IconButton
                aria-label={t("Back", "ย้อนกลับ")}
                disabled={busy}
                onClick={() => (panel === "review" ? open("detail") : list())}
              >
                <ArrowLeft size={21} />
              </IconButton>
            )}
            <b id="tt-dialog-title">
              TimeTourBKK{" "}
              <span>
                ·{" "}
                {panel === "reviews"
                  ? t("Reviews", "รีวิว")
                  : t("Private car", "รถเหมา")}
              </span>
            </b>
          </div>
          <div>
            {language}
            <IconButton
              disabled={busy}
              aria-label={t("Close", "ปิด")}
              onClick={() => open("")}
            >
              <X size={22} />
            </IconButton>
          </div>
        </div>
        <DialogContent ref={content} className="tt-content">
          {panel === "reviews" && (
            <Reviews lang={lang} bookings={rows ?? []} tours={config.tours} />
          )}
          {panel === "detail" &&
            (openForBookings ? (
              <Detail
                {...{
                  lang,
                  choice,
                  config,
                  minDate,
                  firstSlot,
                  update,
                  quote,
                  usdRate,
                  hotelAddress,
                }}
                onAddress={(address) => {
                  setHotelAddress(address);
                  update({});
                }}
                onChat={showChat}
              />
            ) : (
              <Alert severity="warning">
                {t(
                  "This tour is currently closed. Please choose another route.",
                  "ทัวร์นี้ปิดรับชั่วคราว กรุณาเลือกเส้นทางอื่น",
                )}
              </Alert>
            ))}
          {panel === "review" && quote && (
            <>
              {!pickupAvailable && !retry && (
                <Alert
                  severity="warning"
                  action={
                    <Button onClick={() => open("detail")}>
                      {t("Change pickup", "เปลี่ยนจุดรับ")}
                    </Button>
                  }
                >
                  {t(
                    "This pickup point is no longer available.",
                    "จุดรับนี้ปิดให้บริการแล้ว",
                  )}
                </Alert>
              )}
              <Checkout
                {...{ lang, tour, choice, quote, contact, setContact, usdRate }}
                emailLive={config.emailLive}
                pickups={config.pickups}
                busy={busy || !!retry}
                submit={book}
              />
            </>
          )}
          {panel === "done" && receipt && (
            <Receipt
              row={receipt}
              config={config}
              usdRate={usdRate}
              latest={inbox.feed?.items.find((n) => n.ref === receipt.ref)}
              pickups={config.pickups}
              tour={config.tours[receipt.trip]}
              lang={lang}
              onChat={config.chat ? showChat : undefined}
              onUpdate={setReceipt}
            />
          )}
          {(panel === "list" ||
            (panel === "notifications" && !hasBookings)) && (
            <>
              <h2>{tripsLabel}</h2>
              {!rows && !problem && (
                <p>{t("Loading your trips…", "กำลังโหลดการจอง…")}</p>
              )}
              {rows?.length === 0 && (
                <p>
                  {t(
                    "No bookings on this device. Use your booking reference and email below to retrieve one.",
                    "ยังไม่มีการจองบนเครื่องนี้ ค้นหาการจองเดิมด้วยเลขจองและอีเมลด้านล่าง",
                  )}
                </p>
              )}
              {rows?.map((row) => (
                <button
                  className="tt-plain tt-booking"
                  key={row.ref}
                  onClick={() => {
                    setReceipt(row);
                    open("done");
                  }}
                >
                  <span>
                    <strong>
                      {row.tourName?.[lang] ||
                        config.tours[row.trip]?.name[lang]}
                    </strong>
                    <span>
                      {travelDates(row.date, row.days ?? 1, lang)} ·{" "}
                      {row.meetTime} · {money(row.total, lang)}
                    </span>
                    <small>
                      {row.ref} ·{" "}
                      {row.status === "CONFIRMED"
                        ? t("Confirmed", "ยืนยันแล้ว")
                        : t("Cancelled", "ยกเลิกแล้ว")}
                    </small>
                  </span>
                  <ArrowRight size={19} />
                </button>
              ))}
              {rows && (
                <BookingHelp
                  lang={lang}
                  refs={refs}
                  emailLive={config.emailLive}
                  emailUnavailable={config.emailUnavailable}
                  onTrips={list}
                />
              )}
              {problem && (
                <Button onClick={list}>{t("Retry", "ลองใหม่")}</Button>
              )}
            </>
          )}
          {problem && (
            <Alert className="tt-problem" severity="warning">
              {problemText(problem, lang)}
              {problem.previousTotal !== undefined &&
                problem.total !== undefined && (
                  <p>
                    {money(problem.previousTotal, lang)} →{" "}
                    {money(problem.total, lang)}
                  </p>
                )}
              {problem.alternativeDate && (
                <Button
                  onClick={() => update({ date: problem.alternativeDate })}
                >
                  {t("Choose", "เลือก")}{" "}
                  {calendarDate(problem.alternativeDate, lang)}
                </Button>
              )}
              {retry && <Button onClick={list}>{tripsLabel}</Button>}
            </Alert>
          )}
        </DialogContent>
        {panel === "detail" && openForBookings && (
          <div className="tt-bar tt-noprint">
            <div>
              {quote ? (
                <>
                  <small>{t("Total", "ยอดสุทธิ")}</small>
                  <strong>{money(quote.total, lang)}</strong>
                </>
              ) : (
                <>
                  <small>
                    {choice.date
                      ? calendarDate(choice.date, lang)
                      : t("Travel date", "วันเดินทาง")}
                  </small>
                  <button
                    type="button"
                    className="tt-plain"
                    onClick={() =>
                      content.current
                        ?.querySelector("#tt-options")
                        ?.scrollIntoView({ behavior: "smooth" })
                    }
                  >
                    {choice.date
                      ? choice.count +
                        " " +
                        t(choice.count === 1 ? "traveller" : "travellers", "คน")
                      : t("Choose options", "เลือกข้อมูล")}
                  </button>
                </>
              )}
            </div>
            {!privateOk ? (
              <Button
                variant="contained"
                disabled={!config.chat}
                onClick={showChat}
              >
                {config.chat
                  ? t("Contact team", "ติดต่อเจ้าหน้าที่")
                  : t("Chat closed", "แชตปิดอยู่")}
              </Button>
            ) : (
              <Button
                disabled={busy || !pickupAvailable}
                variant="contained"
                size="large"
                endIcon={<ArrowRight size={18} />}
                onClick={() =>
                  quote ? beginReview() : void checkPrice(choice)
                }
              >
                {busy
                  ? t("Checking…", "กำลังตรวจ…")
                  : quote
                    ? t("Go to booking", "ไปหน้าจอง")
                    : t("Check price", "เช็กราคา")}
              </Button>
            )}
          </div>
        )}
        {panel === "review" && quote && (
          <div className="tt-bar tt-noprint">
            <div>
              <small>{t("Total", "ยอดสุทธิ")}</small>
              <strong>{money(quote.total, lang)}</strong>
            </div>
            <Button
              variant="contained"
              size="large"
              disabled={busy || (!pickupAvailable && !retry)}
              form="tt-checkout"
              type="submit"
            >
              {busy
                ? t("Booking…", "กำลังจอง")
                : retry
                  ? t("Retry booking", "ลองจองอีกครั้ง")
                  : t("Confirm booking", "ยืนยันการจอง")}
            </Button>
          </div>
        )}
      </Dialog>
      {config.chat && guestReady && (
        <PassengerChat
          {...choice}
          date={choice.date || minDate}
          tours={config.tours}
          pickups={config.pickups}
          lang={lang}
          open={chat}
          bookingKey={key || undefined}
          onLanguage={switchLanguage}
          onUnread={setUnread}
          onClose={() => setChat(false)}
          onSelect={(next, step) => {
            setChat(false);
            const fromChat = next.pickupId
              ? pickups.find((item) => item.id === next.pickupId)
              : pickupItem?.extra === next.extra
                ? pickupItem
                : pickups.find((item) => item.extra === next.extra);
            const selected = config.tours[next.trip];
            const hotel =
              selected?.kind === "airport" || next.pickupId === "hotel";
            const nextChoice: Choice = {
              trip: next.trip,
              count: next.count,
              children: next.children,
              slot: validSlot(next, selected, firstDeparture(now, selected)),
              largeBags:
                next.trip === choice.trip ? choice.largeBags : undefined,
              date: next.date,
              days: next.days ?? selected?.minDays ?? 1,
              planId: next.planId,
              pickupId: hotel
                ? "hotel"
                : (fromChat?.id ?? next.pickupId ?? pickups[0]?.id),
              extra: hotel ? false : (fromChat?.extra ?? false),
            };
            update(nextChoice);
            open("detail");
            if (
              step === "booking" &&
              fromChat &&
              !hotel &&
              selected?.active &&
              !selected.archived &&
              next.count <= (selected.maxPassengers ?? 4)
            )
              void checkPrice(nextChoice, true);
          }}
        />
      )}
      {chat && config.chat && !guestReady && problem && (
        <Dialog open onClose={() => setChat(false)}>
          <DialogContent>
            <p>{problemText(problem, lang)}</p>
            <Button
              onClick={() => {
                setProblem(null);
                void loadRows();
              }}
            >
              {t("Retry", "ลองใหม่")}
            </Button>
            <Button onClick={() => setChat(false)}>{t("Close", "ปิด")}</Button>
          </DialogContent>
        </Dialog>
      )}
      {disabledChat && (
        <Dialog open onClose={() => setChat(false)}>
          <DialogContent>
            <p>{problemText({ error: "CHAT_OFF" }, lang)}</p>
            <Button onClick={() => setChat(false)}>{t("Close", "ปิด")}</Button>
          </DialogContent>
        </Dialog>
      )}
    </SiteTheme>
  );
}
