import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Image from "next/image";
import { Alert, Autocomplete, Button, TextField } from "@mui/material";
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  ChevronDown,
  CircleDot,
  Clock3,
  Map as MapIcon,
  List,
  MapPin,
  Search,
  TicketPercent,
} from "lucide-react";
import { People, TravelDate, ContactPhones } from "./Fields";
import { defaultPickups, defaultProvinces } from "../master-data";
import {
  availabilityKey,
  calendarDate,
  duration,
  firstDeparture,
  quotedMoney,
  photo,
  preview,
  request,
  rowTimes,
  tr,
  type Availability,
  type Config,
  type Choice,
  type Slot,
} from "./model";

type ExploreProps = {
  lang: number;
  config: Config;
  usdRate?: number;
  setUsd: (enabled: boolean) => void;
  choice: Choice;
  update: (change: Partial<Choice>) => void;
  now: Date;
  initialPanel: string;
  choose: (trip: number, slot: Slot) => void;
  children: (show: (map: boolean) => void) => ReactNode;
};
export default function Explore({
  lang,
  config,
  usdRate,
  setUsd,
  choice,
  update,
  now,
  initialPanel,
  choose,
  children,
}: ExploreProps) {
  const t = tr(lang);
  const [destination, setDest] = useState(-1);
  const [map, setMap] = useState(false);
  const { date, count } = choice;
  const [available, setAvailable] = useState<{
    key: string;
    rows: Availability[];
  } | null>(null);
  const { tours } = config;
  const provinces = config.provinces ?? defaultProvinces;
  const pickups = config.pickups ?? defaultPickups;
  const pickupItem =
    pickups.find((p) => p.active && p.id === choice.pickupId) ??
    pickups.find((p) => p.active);
  // Sort keys for display. Reservations and deep links always use the original index.
  const active = useMemo(
    () =>
      tours
        .map((tour, i) => (tour.active && !tour.archived ? i : -1))
        .filter((i) => i >= 0)
        .sort((a, b) => tours[a].order - tours[b].order),
    [tours],
  );
  const groups = useMemo(() => {
    const byProvince = new Map<string, number[]>();
    for (const province of provinces) {
      if (province.active) byProvince.set(province.id, []);
    }
    for (const i of active) {
      const name = tours[i].place[0].trim().toLowerCase();
      const key =
        tours[i].provinceId ??
        provinces.find(
          (p) => p.active && p.name[0].trim().toLowerCase() === name,
        )?.id ??
        name;
      if (tours[i].provinceId && !byProvince.has(key)) continue;
      const group = byProvince.get(key);
      if (group) group.push(i);
      else byProvince.set(key, [i]);
    }
    return new Map(
      [...byProvince.values()]
        .filter((group) => group.length)
        .map((group) => [group[0], group]),
    );
  }, [active, tours, provinces]);
  const places = [...groups.keys()];
  const dest = groups.has(destination) ? destination : -1;
  const departures = useMemo(
    () =>
      (groups.get(dest) ?? active).map((i) => {
        const first = firstDeparture(now, tours[i]);
        return {
          i,
          minDate: first.minDate,
          slot: date > first.minDate ? ("morning" as const) : first.slot,
        };
      }),
    [groups, active, date, dest, tours, now],
  );
  const minDate =
    departures.map((d) => d.minDate).sort()[0] ?? firstDeparture(now).minDate;
  const key = [
    availabilityKey(choice),
    config.version,
    pickupItem?.id,
    pickupItem?.extra,
    dest,
    ...departures.map((d) => d.minDate + d.slot),
  ].join(":");
  const show = (withMap: boolean) => {
    setMap(withMap);
    document.getElementById("tours")?.scrollIntoView({ behavior: "smooth" });
  };
  useEffect(() => {
    if (initialPanel === "tours")
      document.getElementById("tours")?.scrollIntoView();
  }, [initialPanel]);
  // Different routes can have different same-day cutoffs. Only combine queries
  // for the same date and slot, and always map results back to the permanent ID.
  const checkAvailability = useEffectEvent(async (signal: AbortSignal) => {
    if (!pickupItem) return;
    const eligible = departures.filter(
      ({ i }) => count <= (tours[i].maxPassengers ?? 4),
    );
    const batch = eligible.length > 1;
    const requests = new Map<
      string,
      { date: string; slot: Slot; trips: number[] }
    >();
    for (const { i, minDate, slot } of eligible) {
      const day = date || minDate;
      const id = batch ? day + slot : String(i);
      const group = requests.get(id);
      if (group) group.trips.push(i);
      else requests.set(id, { date: day, slot, trips: [i] });
    }
    await Promise.all(
      [...requests.values()].map(async ({ date, slot, trips: ids }) => {
        const fields = {
          date,
          slot,
          count,
          pickupId: pickupItem.id,
          extra: pickupItem.extra,
          service: "private",
        };
        for (let offset = 0; offset < ids.length; offset += 100) {
          const trips = ids.slice(offset, offset + 100);
          let results: Availability[] = [];
          try {
            results = batch
              ? (
                  await request<{ rows: Availability[] }>(
                    "availabilityBatch",
                    { ...fields, trips },
                    signal,
                  )
                ).rows
              : [
                  await request<Availability>(
                    "availability",
                    { ...fields, trip: trips[0] },
                    signal,
                  ),
                ];
          } catch {
            // Keep the cards usable if a lookup fails.
          }
          if (signal.aborted) return;
          setAvailable((previous) => {
            const rows = previous?.key === key ? previous.rows.slice() : [];
            trips.forEach((id, n) => {
              rows[id] = results?.[n] ?? {
                available: false,
                status: "OFFLINE",
                date,
              };
            });
            return { rows, key };
          });
        }
      }),
    );
  });
  useEffect(() => {
    if (count > 4 || config.offline) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void checkAvailability(controller.signal);
    }, 220);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, count, config.offline]);
  const exceeds = count > 4;
  const currency = (value: number) => quotedMoney(value, lang, usdRate);
  const place = (i: number) =>
    i < 0
      ? t("Anywhere", "ทุกจังหวัด")
      : (provinces.find((p) => p.id === tours[i].provinceId)?.name[lang] ??
        tours[i].place[lang]);
  const options = [-1, ...places];
  const label = t("Destination", "ปลายทาง");
  return (
    <>
      {children(show)}
      <section className="tt-hero" aria-labelledby="tt-headline">
        <Image src="/hero.webp" alt="" fill preload sizes="100vw" unoptimized />
        <div className="tt-width tt-intro">
          <div className="tt-kicker">
            <i />
            {t("Private rides from Bangkok", "เที่ยวรถเหมาจากกรุงเทพฯ")}
          </div>
          <h1 id="tt-headline">
            {t("Thailand,", "เที่ยวไทย")}
            <br />
            <em>{t("one day at a time.", "วันละทริป")}</em>
          </h1>
          <p>
            {t(
              "Choose a route and your pickup point. We’ll do the driving.",
              "เลือกเส้นทางและจุดรับ แล้วให้เราดูแลการเดินทาง",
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
                    ...(groups.get(i) ?? []).flatMap((j) => tours[j].name),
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
            <Banknote size={21} />
            <span>{t("Currency", "สกุลเงิน")}</span>
            <select
              value={usdRate ? "USD" : "THB"}
              onChange={(e) => setUsd(e.target.value === "USD")}
            >
              <option value="THB">THB</option>
              <option value="USD" disabled={!config.usdRate}>
                USD
              </option>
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
                {departures.length}{" "}
                {t(departures.length === 1 ? "tour" : "tours", "ทัวร์")} ·{" "}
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
          {usdRate && (
            <p className="tt-note">
              {t(
                "USD estimates only. Prices are charged in Thai baht.",
                "ราคา USD เป็นราคาโดยประมาณ ยอดชำระจริงเป็นเงินบาท",
              )}{" "}
              1 USD ≈ {usdRate} THB{config.usdDate && " · " + config.usdDate}
            </p>
          )}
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
                "One car seats up to four. For larger groups, please contact our team.",
                "รถหนึ่งคันรองรับไม่เกิน 4 คน หากเดินทางเป็นกลุ่มใหญ่ กรุณาติดต่อเจ้าหน้าที่",
              )}
            </Alert>
          )}
          {!departures.length && (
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
                  {places.map((i, n) => {
                    const [lat, lng] = tours[i].points[0];
                    if (lat < 5 || lat > 21 || lng < 95 || lng > 108.8)
                      return null;
                    return (
                      <button
                        key={i}
                        aria-pressed={dest === i}
                        aria-label={place(i)}
                        title={place(i)}
                        onClick={() => setDest(i === dest ? -1 : i)}
                        className="tt-dest"
                        style={{
                          left: (((lng - 95) * 20) / 276) * 100 + "%",
                          top: (((21 - lat) * 20) / 320) * 100 + "%",
                        }}
                      >
                        {n + 1}
                      </button>
                    );
                  })}
                </div>
                <div className="tt-provinces">
                  {places.map((i, n) => (
                    <button
                      key={i}
                      aria-pressed={dest === i}
                      onClick={() => setDest(i === dest ? -1 : i)}
                    >
                      {n + 1}. {place(i)}
                    </button>
                  ))}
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
              {departures.map(({ i, slot, minDate }) => {
                const tour = config.tours[i];
                const amount = preview(
                  config,
                  tour.kind === "airport" || choice.pickupId === "hotel"
                    ? false
                    : (pickupItem?.extra ?? false),
                  tour,
                );
                const discount = amount.discountPercent;
                const capacity = tour.maxPassengers ?? 4;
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
                      onClick={() => choose(i, slot)}
                    >
                      <div className="tt-photo">
                        <Image
                          src={photo(tour)}
                          unoptimized={tour.image.startsWith(
                            "/api/tour-images/",
                          )}
                          fill
                          sizes="(max-width: 700px) 95vw, 33vw"
                          alt={tour.place[lang]}
                        />
                        <span className="tt-duration">
                          <Clock3 size={14} /> {duration(tour, lang)}
                        </span>
                        {discount > 0 && (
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
                          {rowTimes(slot, tour).departureTime}
                        </div>
                        <p className="tt-status">
                          {count > capacity
                            ? t(
                                `Maximum ${capacity} ${capacity === 1 ? "person" : "people"}`,
                                `รองรับสูงสุด ${capacity} คน`,
                              )
                            : info}
                        </p>
                        {tour.minDays > 1 && (
                          <small className="tt-min-days">
                            {t(
                              `Minimum ${tour.minDays} days · Total for ${tour.minDays} days`,
                              `ขั้นต่ำ ${tour.minDays} วัน · ราคารวม ${tour.minDays} วัน`,
                            )}
                          </small>
                        )}
                        <div className="tt-price-line">
                          <span>
                            {discount > 0 && <s>{currency(amount.subtotal)}</s>}
                            <strong>{currency(amount.total)}</strong> /{" "}
                            {t("car", "คัน")}
                          </span>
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
          <ContactPhones config={config} lang={lang} />
          <span>
            {t(
              "Expressway tolls, tollway fees and parking are not included. All times are in Bangkok time.",
              "ราคาไม่รวมค่าทางด่วน ค่าทางยกระดับโทลล์เวย์ และค่าที่จอดรถ เวลาทั้งหมดเป็นเวลาไทย",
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
