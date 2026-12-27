import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { Alert, Autocomplete, Button, TextField } from "@mui/material";
import {
  ArrowRight,
  ArrowUpRight,
  BusFront,
  CalendarDays,
  CarFront,
  ChevronDown,
  CircleDot,
  Clock3,
  Map as MapIcon,
  List,
  MapPin,
  Search,
  TicketPercent,
} from "lucide-react";
import { People, TravelDate } from "./Fields";
import {
  availabilityKey,
  calendarDate,
  locations,
  money,
  photo,
  preview,
  request,
  rowTimes,
  tr,
  type Availability,
  type Config,
  type Choice,
} from "./model";

type ExploreProps = {
  lang: number;
  config: Config;
  choice: Choice;
  update: (change: Partial<Choice>) => void;
  minDate: string;
  initialPanel: string;
  choose: (trip: number) => void;
  children: (show: (map: boolean) => void) => ReactNode;
};
export default function Explore({
  lang,
  config,
  choice,
  update,
  minDate,
  initialPanel,
  choose,
  children,
}: ExploreProps) {
  const t = tr(lang);
  const [dest, setDest] = useState(-1);
  const [map, setMap] = useState(false);
  const { date, count, shared, slot } = choice;
  const [available, setAvailable] = useState<{
    key: string;
    rows: Availability[];
  } | null>(null);
  const active = config.tours
    .map((v, i) => (v.active ? i : -1))
    .filter((i) => i >= 0);
  const filtered = active.filter((i) => dest === -1 || i === dest);
  const key = availabilityKey(choice) + ":" + config.version;
  const show = (withMap: boolean) => {
    setMap(withMap);
    document.getElementById("tours")?.scrollIntoView({ behavior: "smooth" });
  };
  useEffect(() => {
    if (initialPanel === "tours")
      document.getElementById("tours")?.scrollIntoView();
  }, [initialPanel]);
  useEffect(() => {
    if (shared || count > 4 || config.offline) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const rows = await Promise.all(
        config.tours.map(async (tour, trip) => {
          try {
            if (tour.active)
              return await request<Availability>(
                "availability",
                {
                  trip,
                  date: date || minDate,
                  count,
                  extra: false,
                  slot,
                  service: "private",
                },
                controller.signal,
              );
          } catch {
            /* A failed availability lookup does not hide the route. */
          }
          return { available: false, status: "OFFLINE", date: "" };
        }),
      );
      if (!controller.signal.aborted) setAvailable({ rows, key });
    }, 220);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, date, count, slot, config.tours, config.offline, minDate, shared]);
  const amount = preview(config, false);
  const pricePending = t(
    "Daily charter based on distance",
    "เหมารายวันเป็นระยะทาง",
  );
  const exceeds = count > 4 && !shared;
  const place = (i: number) =>
    i < 0 ? t("Anywhere", "ทุกจังหวัด") : config.tours[i].place[lang];
  const options = [-1, ...active];
  const discount = amount.discountPercent;
  const label = t("Destination", "ปลายทาง");
  return (
    <>
      {children(show)}
      <section className="tt-hero" aria-labelledby="tt-headline">
        <Image src="/hero.webp" alt="" fill preload sizes="100vw" unoptimized />
        <div className="tt-width tt-intro">
          <div className="tt-kicker">
            <i />
            {t("Day trips from Bangkok", "ทริปหนึ่งวันจากกรุงเทพฯ")}
          </div>
          <h1 id="tt-headline">
            {t("Thailand,", "เที่ยวไทย")}
            <br />
            <em>{t("one day at a time.", "วันละทริป")}</em>
          </h1>
          <p>
            {t(
              "Choose your route. We’ll get you there and back.",
              "เลือกเส้นทางที่ชอบ แล้วให้เราดูแลการเดินทางไปกลับ",
            )}
          </p>
        </div>
      </section>
      <main className="tt-width">
        <form
          className="tt-search"
          onSubmit={(e) => {
            e.preventDefault();
            show(map);
          }}
        >
          <label className="tt-field">
            <CircleDot size={20} />
            <span>{t("From", "ต้นทาง")}</span>
            <select aria-label={t("From", "ต้นทาง")}>
              <option>{t("Bangkok", "กรุงเทพฯ")}</option>
            </select>
          </label>
          <div className="tt-field tt-destination">
            <MapPin size={21} />
            <label htmlFor="tt-destination">{label}</label>
            <Autocomplete
              key={lang}
              id="tt-destination"
              options={options}
              value={dest}
              getOptionLabel={place}
              disableClearable
              autoHighlight
              autoSelect
              openOnFocus
              selectOnFocus
              noOptionsText={t("No matching province", "ไม่พบจังหวัดที่ตรงกัน")}
              filterOptions={(items, state) =>
                items.filter((i) =>
                  [
                    place(i),
                    ...(config.tours[i]?.place || []),
                    ...(config.tours[i]?.name || []),
                  ]
                    .join(" ")
                    .toLocaleLowerCase()
                    .includes(state.inputValue.trim().toLocaleLowerCase()),
                )
              }
              onChange={(_, value) => setDest(value)}
              popupIcon={<ChevronDown size={15} />}
              renderInput={(params) => (
                <TextField
                  {...params}
                  variant="standard"
                  slotProps={{
                    ...params.slotProps,
                    input: {
                      ...params.slotProps.input,
                      disableUnderline: true,
                    },
                  }}
                />
              )}
            />
          </div>
          <TravelDate {...{ choice, lang, update, minDate }} />
          <People {...{ choice, lang, update }} />
          <label className="tt-field">
            {shared ? <BusFront size={21} /> : <CarFront size={21} />}
            <span>{t("Service", "บริการ")}</span>
            <select
              value={shared ? "shared" : "private"}
              onChange={(e) => update({ shared: e.target.value === "shared" })}
            >
              <option value="private">{t("Private car", "รถเหมาส่วนตัว")}</option>
              <option value="shared">{t("Shared tour", "ทัวร์ร่วม")}</option>
            </select>
          </label>
          <Button
            variant="contained"
            size="large"
            type="submit"
            startIcon={<Search size={20} />}
          >
            {t("Find tours", "ค้นหาทัวร์")}
          </Button>
        </form>
        <section id="tours" className="tt-results">
          <div className="tt-row tt-result-title">
            <div>
              <h2>
                {dest === -1
                  ? t("Explore day trips", "ทริปยอดนิยม")
                  : place(dest)}
              </h2>
              <p>
                {filtered.length}{" "}
                {t(filtered.length === 1 ? "tour" : "tours", "ทัวร์")} ·{" "}
                {t("From Bangkok", "จากกรุงเทพฯ")} · {count}{" "}
                {t(count === 1 ? "traveller" : "travellers", "คน")}
              </p>
            </div>
            <div className="tt-actions">
              {dest !== -1 && (
                <Button onClick={() => setDest(-1)}>
                  {t("Show all", "ดูทั้งหมด")}
                </Button>
              )}
              <Button
                variant="outlined"
                startIcon={map ? <List size={18} /> : <MapIcon size={18} />}
                onClick={() => setMap(!map)}
              >
                {map ? t("View list", "ดูรายการ") : t("View map", "ดูแผนที่")}
              </Button>
            </div>
          </div>
          {config.offline && (
            <Alert severity="warning">
              {t(
                "Showing sample routes. Live availability is temporarily unavailable.",
                "แสดงเส้นทางตัวอย่าง ระบบตรวจรถว่างไม่พร้อมชั่วคราว",
              )}
            </Alert>
          )}
          {exceeds && (
            <Alert severity="warning">
              {t(
                "One car seats four. Reduce your group or select a shared tour to ask for a quote.",
                "รถหนึ่งคันรองรับ 4 คน กรุณาลดจำนวนคนหรือเลือกทัวร์ร่วมเพื่อสอบถามราคา",
              )}
            </Alert>
          )}
          {!filtered.length && (
            <Alert severity="info">
              {t(
                "No published tours for these filters.",
                "ไม่มีทัวร์ที่เปิดให้บริการตามตัวกรองนี้",
              )}
            </Alert>
          )}
          <div className={map ? "tt-browse tt-with-map" : "tt-browse"}>
            {map && (
              <div className="tt-country">
                <h3>{t("Thailand tour map", "แผนที่ทัวร์ประเทศไทย")}</h3>
                <div className="tt-outline">
                  {active.map((i) => {
                    const [lat, lng] = locations[i][0];
                    return (
                      <button
                        key={i}
                        aria-pressed={dest === i}
                        onClick={() => setDest(i === dest ? -1 : i)}
                        className={"tt-dest tt-dest-" + i}
                        style={{
                          left: (((lng - 95) * 20) / 276) * 100 + "%",
                          top: (((21 - lat) * 20) / 320) * 100 + "%",
                        }}
                      >
                        <span>{place(i)}</span>
                      </button>
                    );
                  })}
                </div>
                <small>
                  {t(
                    "Tap a province to filter tours.",
                    "แตะจังหวัดเพื่อเลือกเส้นทาง",
                  )}{" "}
                  ·{" "}
                  <a
                    href="https://www.naturalearthdata.com/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Natural Earth
                  </a>
                </small>
              </div>
            )}
            <div className="tt-cards">
              {filtered.map((i) => {
                const tour = config.tours[i];
                const row =
                  available?.key === key ? available.rows[i] : undefined;
                const info =
                  config.offline || row?.error || row?.status === "OFFLINE"
                    ? t("Check availability", "ตรวจสอบรถว่าง")
                    : !row
                      ? t("Checking availability…", "กำลังตรวจสอบรถว่าง…")
                      : row.available
                        ? t("Available", "รถว่าง")
                        : row.status === "CLOSED"
                          ? t("Closed", "ปิดรับ")
                          : t("Sold out", "เต็ม");
                return (
                  <article key={i} className="tt-card">
                    <button
                      type="button"
                      className="tt-plain"
                      onClick={() => choose(i)}
                    >
                      <div className="tt-photo">
                        <Image
                          src={photo(tour)}
                          fill
                          sizes="(max-width: 700px) 95vw, 33vw"
                          alt={tour.place[lang]}
                        />
                        <span className="tt-duration">
                          <Clock3 size={14} /> 11 {t("hours", "ชม.")}
                        </span>
                        {!shared && discount > 0 && (
                          <span className="tt-off">
                            <TicketPercent size={15} />
                            {discount}% {t("off", "ลด")}
                          </span>
                        )}
                      </div>
                      <div className="tt-card-body">
                        <div className="tt-place">
                          <MapPin size={15} />
                          {place(i)}
                        </div>
                        <h3>{tour.name[lang]}</h3>
                        <div className="tt-depart">
                          <CalendarDays size={15} />
                          {calendarDate(date || minDate, lang)} ·{" "}
                          {rowTimes(slot).departureTime}
                        </div>
                        <p className="tt-status">
                          {shared
                            ? t("Ask for a quote", "สอบถามราคา")
                            : exceeds
                              ? t("Maximum 4 people", "รองรับสูงสุด 4 คน")
                              : info}
                        </p>
                        <div className="tt-price-line">
                          {shared ? (
                            <strong>{pricePending}</strong>
                          ) : (
                            <span>
                              {discount > 0 && (
                                <s>{money(amount.baseFare, lang)}</s>
                              )}
                              <strong>{money(amount.total, lang)}</strong> /{" "}
                              {t("car", "คัน")}
                            </span>
                          )}
                          <span className="tt-arrow">
                            <ArrowUpRight size={20} />
                          </span>
                        </div>
                        <span className="tt-sr">
                          {t("View itinerary", "ดูโปรแกรม")}
                        </span>
                      </div>
                    </button>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
        <footer className="tt-foot">
          <span>
            {t(
              "UAT · Sample itineraries and illustrative photos. Test bookings only.",
              "UAT · โปรแกรมและภาพประกอบตัวอย่าง สำหรับทดสอบการจองเท่านั้น",
            )}
          </span>
          <a href="#top">
            {t("Back to top", "กลับด้านบน")} <ArrowRight size={15} />
          </a>
        </footer>
      </main>
    </>
  );
}
