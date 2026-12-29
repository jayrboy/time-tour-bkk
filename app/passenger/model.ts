import {
  bundledCover,
  clockTime,
  toMinutes,
  tourSlots,
  type TourSlot,
  tourRates,
  tourTimes,
  type CatalogTour,
} from "../tour-catalog";
import { defaultPickups, type MasterItem, type Pickup } from "../master-data";
import { marketGallery, marketPlan } from "../trips";

import { fareBreakdown, amounts } from "../fares";
export type Tour = CatalogTour;
export type Config = {
  usdRate?: number;
  usdDate?: string;
  contactPhone?: string;
  contactPhone2?: string;
  discount: number;
  discountEnabled: boolean;
  baseFare: number;
  extraFare: number;
  version: number;
  ai: boolean;
  chat: boolean;
  emailLive?: boolean;
  emailUnavailable?: boolean;
  offline?: boolean;
  tours: Tour[];
  pickups?: Pickup[];
  provinces?: MasterItem[];
};
export type Slot = TourSlot;
export const largeBagCounts = [0, 1, 2] as const;
export type Choice = {
  trip: number;
  date: string;
  count: number;
  children: number;
  extra: boolean;
  pickupId?: string;
  days?: number;
  planId?: string;
  largeBags?: number;
  slot: Slot;
};
export type Fare = ReturnType<typeof amounts>;
type PickupSnapshot = {
  pickupAddress?: string;
  pickupId?: string;
  pickup?: string[];
  pickupPoint?: Point;
};
export type Quote = Fare &
  PickupSnapshot & {
    largeBags?: number;
    planName?: string[];
    checkedAt: string;
    expiresAt: string;
    quoteId: string;
    meetTime: string;
    departureTime: string;
    returnTime: string;
  };
export type Availability = {
  available: boolean;
  status: string;
  date: string;
  alternativeDate?: string;
  error?: string;
};
export type Booking = Choice &
  PickupSnapshot &
  Fare & {
    tourName?: string[];
    planName?: string[];
    ref: string;
    status: "CONFIRMED" | "CANCELLED";
    payment: "UNPAID";
    pickupPaymentPercent?: number;
    meetTime: string;
    departureTime: string;
    returnTime: string;
    locale: string;
    changeRequested?: "cancel" | "reschedule";
  };
export type Contact = {
  name: string;
  email: string;
  phone: string;
  locale: number;
  accepted: boolean;
};
export type Translate = (en: string, th: string) => string;
export const tr =
  (lang: number): Translate =>
  (en, th) =>
    lang ? th : en;
export function validDay(value: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    !isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export const dayAfter = (date: string) =>
  new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
export function firstDeparture(
  now: Date,
  tour?: Tour,
): { minDate: string; slot: Slot } {
  const bangkok = new Date(now.getTime() + 7 * 3600000).toISOString();
  const date = bangkok.slice(0, 10);
  for (const slot of tourSlots(tour)) {
    const { meetTime } = tourTimes(slot, tour);
    const meeting = Date.parse(date + "T" + meetTime + ":00+07:00");
    if (+now < meeting - 15 * 60000) return { minDate: date, slot };
  }
  return { minDate: dayAfter(date), slot: "morning" };
}

export function validSlot(
  { slot, date }: Pick<Choice, "slot" | "date">,
  tour: Tour,
  first: ReturnType<typeof firstDeparture>,
): Slot {
  if (tourSlots(tour).includes(slot)) return slot;
  return date > first.minDate ? "morning" : first.slot;
}

export function duration(tour: Tour, lang: number) {
  const t = tr(lang);
  if (tour.kind === "airport") return t("One way", "เที่ยวเดียว");
  const minutes = tour.durationMinutes ?? 510;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return (
    hours +
    " " +
    t(hours === 1 ? "hour" : "hours", "ชม.") +
    (rest ? " " + rest + t(" min", " นาที") : "")
  );
}
export const calendarDate = (date: string, lang: number) =>
  new Intl.DateTimeFormat(lang ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(date + "T12:00:00+07:00"));
export const bangkokTime = (utc: string, lang: number) =>
  new Intl.DateTimeFormat(lang ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(utc));
export function money(baht: number, lang: number) {
  const amount = baht.toLocaleString(lang ? "th-TH" : "en-GB", {
    maximumFractionDigits: 2,
  });
  return lang ? amount + " บาท" : "THB " + amount;
}
export function quotedMoney(baht: number, lang: number, rate?: number) {
  if (!rate || rate <= 0) return money(baht, lang);
  return (
    "≈ USD " +
    (baht / rate).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}
export function travelDates(date: string, days: number, lang: number) {
  const start = calendarDate(date, lang);
  if (days <= 1) return start;
  const end = new Date(Date.parse(date) + (days - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  return start + " – " + calendarDate(end, lang);
}
// Display-only estimate. The review and receipt always use the server's snapshot.
export function preview(
  config: Config,
  extra: boolean,
  tour?: Tour,
  days = tour?.minDays ?? 1,
): Fare {
  const rates = tour ? tourRates(config, tour) : config;
  return amounts(fareBreakdown(rates, extra, "WEB", days));
}
export function availabilityKey({
  date,
  count,
  slot,
}: Pick<Choice, "date" | "count" | "slot">) {
  return [date, count, slot].join(":");
}
export const rowTimes = tourTimes;

export type Point = [number, number];
export type Stop = {
  name: string;
  image?: string;
  visitMinutes?: number;
  time: string;
  description: string;
  point: Point;
};
export function pickup(
  extra: boolean,
  lang: number,
  item?: Pickup,
  snapshot?: PickupSnapshot,
) {
  // Legacy bookings only recorded a surcharge flag. Their original pickup
  // coordinates are independent of any later edits to the master list.
  const source = item ?? defaultPickups[extra ? 1 : 0];
  return {
    name: snapshot?.pickup?.[lang] || source.name[lang],
    point: snapshot?.pickupPoint ?? source.point,
  };
}
export const mapURL = (point: Point) =>
  "https://www.google.com/maps/search/?api=1&query=" + point.join(",");
export function photo({ image }: Pick<Tour, "image">) {
  if (image.startsWith("/api/tour-images/")) return image;
  return (
    bundledCover(image) ??
    {
      thailand: "/ayutthaya.webp",
      sea: "/pattaya.webp",
      bangkok: "/bangkok.jpg",
    }[image] ??
    "/bangkok.jpg"
  );
}

// Offsets cover 5h15 in Ayutthaya, including the gaps for local travel.
// Reserve 90 min outbound and 105 min for the trip back to Bangkok.
const marketVisits = [
  [0, 45, "Visit the seated Buddha by the river.", "สักการะหลวงพ่อโตริมแม่น้ำ"],
  [
    75,
    180,
    "Walk the market and take a lunch break.",
    "เดินตลาดน้ำและพักรับประทานอาหารกลางวัน",
  ],
  [
    205,
    250,
    "Explore the old temple and the Buddha head in the tree roots.",
    "ชมโบราณสถานและเศียรพระในรากไม้",
  ],
  [
    270,
    315,
    "Walk the riverside ruins before returning to Bangkok.",
    "เดินชมวัดริมแม่น้ำก่อนเดินทางกลับกรุงเทพฯ",
  ],
] as const;

export function itinerary(
  tour: Tour,
  choice: Pick<Choice, "extra" | "slot" | "pickupId" | "planId">,
  lang: number,
  item?: Pickup,
  snapshot?: PickupSnapshot,
): Stop[] {
  const t = tr(lang);
  const { slot, extra, pickupId, planId } = choice;
  const { meetTime, departureTime, returnTime } = rowTimes(slot, tour);
  const route = tour.plans?.find((plan) => plan.id === planId) ?? tour;
  const stops: Stop[] = route.stops.map((names, i) => ({
    name: names[lang] || names[0],
    point: route.points[i],
    time: "",
    description: "",
  }));
  const visitMinutes = toMinutes(returnTime) - toMinutes(departureTime) - 195;
  // Never attach a preset timetable to custom stops or an impractically short charter.
  if (
    tour.id === 0 &&
    route.id === marketPlan.id &&
    visitMinutes >= 270 &&
    stops.length === marketVisits.length &&
    stops.every(({ point }, i) =>
      point.every((v, j) => v === marketPlan.points[i][j]),
    )
  ) {
    const start = toMinutes(departureTime) + 90;
    const at = (offset: number) =>
      start + Math.round((offset * visitMinutes) / 315);
    stops.forEach((stop, i) => {
      const [from, until, en, th] = marketVisits[i];
      stop.time = clockTime(at(from)) + "–" + clockTime(at(until));
      stop.visitMinutes = at(until) - at(from);
      stop.description = t(en, th);
      const image = marketGallery[i];
      if (image && tour.gallery?.includes(image)) stop.image = photo({ image });
    });
  }
  // A private hotel address has no public coordinates. Keep it off the map,
  // including external links, and show it only in the booking details.
  if (pickupId === "hotel" || tour.kind === "airport") return stops;
  const origin = pickup(extra, lang, item, snapshot);
  return [
    {
      ...origin,
      time:
        meetTime === departureTime ? meetTime : meetTime + "–" + departureTime,
      description: t(
        "Meet your driver at the selected pickup point.",
        "พบคนขับที่จุดรับที่เลือก",
      ),
    },
    ...stops,
    {
      ...origin,
      time: returnTime,
      description: t(
        "Estimated return to the same pickup point.",
        "กลับถึงจุดรับเดิมโดยประมาณ",
      ),
    },
  ];
}

export async function request<T>(
  action: string,
  body: object = {},
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch("/api/trips", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...("key" in body ? { "Idempotency-Key": String(body.key) } : {}),
    },
    body: JSON.stringify({ action, ...body }),
    signal,
  });
  const data = await res.json();
  if (!res.ok && !data.error) throw new Error("OFFLINE");
  return data;
}
