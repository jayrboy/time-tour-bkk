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
  Bell,
  Compass,
  Globe2,
  Map,
  MessagesSquare,
  Ticket,
  X,
} from "lucide-react";
import Inbox from "../Inbox";
import PassengerChat from "../chat/PassengerChat";
import SiteTheme from "../SiteTheme";
import {
  calendarDate,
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

type Panel = "" | "detail" | "review" | "done" | "list";
type Props = {
  initialConfig: Config;
  initialLang: number;
  initialTrip: number;
  initialPanel: string;
  initialDate: string;
  initialSlot: Choice["slot"];
  minDate: string;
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
    CAPACITY: t("One car seats up to four people.", "รถหนึ่งคันรองรับไม่เกิน 4 คน"),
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
      "The fare or discount changed. Check the new price and confirm again.",
      "เรทหรือส่วนลดเปลี่ยนไป โปรดเช็กราคาใหม่แล้วยืนยันอีกครั้ง",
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
  minDate,
}: Props) {
  const [lang, setLang] = useState(initialLang);
  const [config, setConfig] = useState(initialConfig);
  const [choice, setChoice] = useState<Choice>({
    trip: initialTrip,
    date: initialDate,
    count: 2,
    children: 0,
    extra: false,
    shared: false,
    slot: initialSlot,
  });
  const [panel, setPanel] = useState<Panel>(
    initialPanel === "list"
      ? "list"
      : ["detail", "booking"].includes(initialPanel)
        ? "detail"
        : "",
  );
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [guestReady, setGuestReady] = useState(false);
  const listRequest = useRef<Promise<boolean> | null>(null);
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
  const tour = config.tours[choice.trip];
  const privateOk = choice.count <= 4 && !choice.shared;
  const showChat = () => setChat(true);
  // The first list response establishes the guest cookie. Deep links and a
  // fast first click must share that request, including in React Strict Mode.
  const loadRows = useCallback(() => {
    if (listRequest.current) return listRequest.current;
    const pending = request<{ rows?: Booking[] }>("list")
      .then((result) => {
        if (!result.rows) throw Error();
        setRows(result.rows);
        setGuestReady(true);
        return true;
      })
      .catch(() => {
        setProblem({ error: "OFFLINE" });
        return false;
      })
      .finally(() => {
        listRequest.current = null;
      });
    listRequest.current = pending;
    return pending;
  }, []);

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
      try {
        const response = await fetch("/api/public", { cache: "no-store" });
        if (!response.ok) return;
        const current: Config = await response.json();
        if (active)
          setConfig((previous) =>
            current.version === previous.version &&
            current.offline === previous.offline &&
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
  function update(change: Partial<Choice>) {
    generation.current++;
    setChoice((old) => ({ ...old, ...change }));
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
        service: selected.shared ? "shared" : "private",
      });
      if (generation.current !== token) return;
      if (!answer.available || !answer.quoteId) {
        setProblem({
          error: answer.error || answer.status || "OFFLINE",
          alternativeDate: answer.alternativeDate,
        });
        return;
      }
      setQuote(answer);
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
    if (!quote || sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const payload = retry ?? { ...contact, key, quoteId: quote.quoteId };
    try {
      const result = await request<{ row?: Booking } & Problem>(
        "book",
        payload,
      );
      if (result.row?.ref && result.row.status === "CONFIRMED") {
        setReceipt(result.row);
        setRows((old) => [
          result.row!,
          ...(old ?? []).filter((r) => r.ref !== result.row!.ref),
        ]);
        setRetry(null);
        setQuote(null);
        setContact(blankContact(lang));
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
          {...{ config, lang, choice, minDate, initialPanel, update }}
          choose={(trip) => {
            update({ trip });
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
                </nav>
                <div className="tt-tools">
                  {guestReady ? (
                    <Inbox lang={lang} onTrips={list} onChat={showChat} />
                  ) : (
                    <IconButton
                      color="inherit"
                      aria-label={t("Load notifications", "โหลดการแจ้งเตือน")}
                      onClick={() => void loadRows()}
                    >
                      <Bell size={20} />
                    </IconButton>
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
        open={!!panel}
        fullWidth
        maxWidth={panel === "detail" ? "md" : "sm"}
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
              TimeTourBKK <span>· {t("Sample itinerary", "โปรแกรมตัวอย่าง")}</span>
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
          {panel === "detail" &&
            (tour.active ? (
              <Detail
                {...{ lang, choice, config, minDate, update, quote }}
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
            <Checkout
              {...{ lang, tour, choice, quote, contact, setContact }}
              busy={busy || !!retry}
              submit={book}
            />
          )}
          {panel === "done" && receipt && (
            <Receipt
              row={receipt}
              tour={config.tours[receipt.trip]}
              lang={lang}
              onChat={config.chat ? showChat : undefined}
              onUpdate={setReceipt}
            />
          )}
          {panel === "list" && (
            <>
              <h2>{tripsLabel}</h2>
              {!rows && !problem && (
                <p>{t("Loading your trips…", "กำลังโหลดการจอง…")}</p>
              )}
              {rows?.length === 0 && (
                <p>
                  {t(
                    "No bookings on this device. Open Notifications to recover a booking with your email.",
                    "ยังไม่มีการจองบนเครื่องนี้ เปิดการแจ้งเตือนเพื่อยืนยันการจองเดิมด้วยอีเมล",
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
                      {calendarDate(row.date, lang)} · {row.meetTime} ·{" "}
                      {money(row.total, lang)}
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
        {panel === "detail" && tour.active && (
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
            {choice.shared || !privateOk ? (
              <Button
                variant="contained"
                disabled={!config.chat}
                onClick={showChat}
              >
                {config.chat
                  ? choice.shared
                    ? t("Ask for a quote", "สอบถามราคา")
                    : t("Contact team", "ติดต่อเจ้าหน้าที่")
                  : t("Chat closed", "แชตปิดอยู่")}
              </Button>
            ) : (
              <Button
                disabled={busy}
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
              disabled={busy}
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
          lang={lang}
          open={chat}
          bookingKey={key || undefined}
          onLanguage={switchLanguage}
          onUnread={setUnread}
          onClose={() => setChat(false)}
          onSelect={(next, step) => {
            setChat(false);
            update(next);
            open("detail");
            if (step === "booking" && !next.shared && next.count <= 4)
              void checkPrice(next, true);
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
