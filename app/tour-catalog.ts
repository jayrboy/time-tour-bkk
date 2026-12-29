import { trips } from "./trips";
import type { PricingConfig } from "./fares";
// Slot keys are persisted in bookings. Their times come from each tour's schedule.
export const allSlots = [
  "morning",
  "eight",
  "late",
  "nine",
  "last",
  "ten",
  "ten-thirty",
] as const;
export type TourSlot = (typeof allSlots)[number];
export type ItineraryPlan = {
  id: string;
  name: string[];
  stops: string[][];
  points: [number, number][];
};
export function requiredDays(tour: Partial<CatalogTour>) {
  return ["prachuap-khiri-khan", "kanchanaburi"].includes(tour.provinceId ?? "")
    ? 2
    : 1;
}

export type CatalogTour = {
  // Permanent numeric key used by reservations, quotes and old QR links. Never renumber.
  id: number;
  order: number;
  active: boolean;
  archived: boolean;
  name: string[];
  place: string[];
  provinceId?: string;
  minDays: number;
  kind: "province" | "airport" | "bangkok";
  plans: ItineraryPlan[];
  description: string[];
  stops: string[][];
  points: [number, number][];
  image: string;
  gallery: string[];
  baseFare: number | null;
  discount: number | null;
  maxPassengers: number;
  departures: string[];
  durationMinutes: number;
};

export function newTour(id: number): CatalogTour {
  return {
    id,
    order: id,
    plans: [],
    kind: "province",
    minDays: 1,
    active: false,
    archived: false,
    name: ["", ""],
    place: ["", ""],
    description: ["", ""],
    stops: [["", ""]],
    points: [[13.7563, 100.5018]],
    image: "bangkok",
    gallery: [],
    baseFare: null,
    discount: null,
    maxPassengers: 4,
    departures: ["07:30", "08:00", "08:30", "09:00", "09:30"],
    durationMinutes: 510,
  };
}

// Fill only old stored records and browser fixtures. New admin submissions are validated as-is.
export function normalizeTour(
  tour: Partial<CatalogTour>,
  id: number,
): CatalogTour {
  const seed = trips[id];
  return {
    ...newTour(id),
    ...(seed
      ? {
          ...seed,
          active: true,
          minDays: requiredDays(seed),
          ...(id === 1
            ? { kind: "bangkok" as const, baseFare: 1500, discount: 0 }
            : id === 9
              ? {
                  kind: "airport" as const,
                  baseFare: 700,
                  discount: 0,
                  durationMinutes: 120,
                  description: [
                    "One-way transfer from your Bangkok hotel to Suvarnabhumi Airport. Travel time depends on traffic.",
                    "รับที่โรงแรมในกรุงเทพฯ ส่งสนามบินสุวรรณภูมิเที่ยวเดียว ระยะเวลาขึ้นอยู่กับการจราจร",
                  ],
                }
              : {}),
        }
      : {}),
    ...tour,
    id,
  };
}

export type TourClock = Partial<
  Pick<CatalogTour, "departures" | "durationMinutes">
>;
export const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
export function clockTime(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
export function tourSlots(tour?: TourClock): TourSlot[] {
  const count = tour?.departures?.length ?? 2;
  return count === 2 ? ["morning", "late"] : allSlots.slice(0, count);
}

// Leave 15 minutes after the latest return for the car to turn around.
export function maxTourDuration(departures: string[]) {
  const last = toMinutes(departures.at(-1) ?? "");
  const pickup = last - (departures.length === 2 ? 30 : 0);
  return Number.isFinite(pickup) ? Math.min(1200, 23 * 60 + 44 - pickup) : 1200;
}
export function tourTimes(slot: TourSlot, tour?: TourClock) {
  const departures = tour?.departures ?? ["07:30", "08:30"];
  const index = tourSlots(tour).indexOf(slot);
  const departureTime = departures[Math.max(0, index)];
  // Historical two-slot records used a separate meeting half an hour earlier.
  const meeting = toMinutes(departureTime) - (departures.length === 2 ? 30 : 0);
  return {
    meetTime: clockTime(meeting),
    departureTime,
    returnTime: clockTime(meeting + (tour?.durationMinutes ?? 660)),
  };
}

export function tourRates(
  config: PricingConfig,
  tour?: Partial<
    Pick<CatalogTour, "baseFare" | "discount" | "kind" | "provinceId">
  >,
): PricingConfig {
  return {
    baseFare: tour?.baseFare ?? config.baseFare,
    extraFare: config.extraFare,
    discount: tour?.discount ?? config.discount,
    discountEnabled:
      (!tour?.kind || tour.kind === "province") &&
      tour?.provinceId !== "bangkok" &&
      tour?.discount !== 0 &&
      (tour?.discount != null || config.discountEnabled),
  };
}
export const tourImagePattern =
  /^(?:thailand|bangkok|sea|\/api\/covers\/(?:hua-hin|nakhon-nayok|ratchaburi|kanchanaburi|nakhon-pathom|chachoengsao|suvarnabhumi|bang-saen|ko-kret|ancient-city|phanan-choeng|ayothaya-market)|\/api\/tour-images\/[a-f0-9]{64})$/;

// Keep existing catalog and gallery references valid without rewriting saved tours.
export function bundledCover(image: string) {
  const prefix = "/api/covers/";
  if (image.startsWith(prefix) && tourImagePattern.test(image))
    return `/covers/${image.slice(prefix.length)}.webp`;
}

export function tourValidation(tour: CatalogTour): string[] | null {
  const short = (pair: string[]) =>
    pair.length === 2 &&
    pair.every((v) => !!v.trim() && v.trim().length <= 160);
  if (!short(tour.name) || !short(tour.place))
    return [
      "Enter the title and province in both languages (up to 160 characters each).",
      "กรอกชื่อทัวร์และจังหวัดทั้งสองภาษา ช่องละไม่เกิน 160 ตัวอักษร",
    ];
  if (
    !Number.isInteger(tour.minDays) ||
    tour.minDays < requiredDays(tour) ||
    tour.minDays > 7 ||
    (tour.kind === "airport" && tour.minDays !== 1)
  )
    return ["Check the minimum booking length.", "ตรวจสอบจำนวนวันจองขั้นต่ำ"];
  if (
    tour.plans.length > 4 ||
    new Set(tour.plans.map((p) => p.id)).size !== tour.plans.length ||
    tour.plans.some(
      (p) =>
        !short(p.name) ||
        !p.stops.length ||
        p.stops.length > 12 ||
        !p.stops.every(short) ||
        p.stops.length !== p.points.length ||
        p.points.some(
          ([lat, lng]) => !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180),
        ),
    )
  )
    return [
      "Check alternative plans, stops and coordinates.",
      "ตรวจสอบแผนสำรอง จุดแวะและพิกัด",
    ];
  if (tour.description.some((v) => v.length > 1500))
    return [
      "Limit each description to 1,500 characters.",
      "คำอธิบายแต่ละภาษายาวได้ไม่เกิน 1,500 ตัวอักษร",
    ];
  if (!tour.stops.length || tour.stops.length > 12 || !tour.stops.every(short))
    return [
      "Add 1–12 stops with names in both languages.",
      "เพิ่มจุดแวะ 1–12 จุดและกรอกชื่อทั้งสองภาษา",
    ];
  if (
    tour.points.length !== tour.stops.length ||
    tour.points.some(
      ([lat, lon]) => !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180),
    )
  )
    return [
      "Check latitude and longitude for each stop.",
      "ตรวจสอบละติจูดและลองจิจูดของทุกจุดแวะ",
    ];
  if (tour.active && tour.archived)
    return ["Restore a tour before opening it.", "นำทัวร์ออกจากคลังก่อนเปิดขาย"];
  if (!Number.isInteger(tour.order) || tour.order < 0 || tour.order > 99999)
    return [
      "Order must be a whole number from 0 to 99,999.",
      "ระบุลำดับเป็นจำนวนเต็ม 0–99,999",
    ];
  if (
    !Number.isInteger(tour.maxPassengers) ||
    tour.maxPassengers < 1 ||
    tour.maxPassengers > 4
  )
    return [
      "Set a limit of 1–4 passengers per car.",
      "กำหนดผู้โดยสาร 1–4 คนต่อคัน",
    ];
  if (!tour.departures.every((t) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)))
    return ["Enter all departure times.", "ระบุเวลาออกเดินทางให้ครบทุกรอบ"];
  const minutes = tour.departures.map(toMinutes);
  if (
    minutes[0] < 45 ||
    ![2, 5, 7].includes(minutes.length) ||
    minutes.some((n, i) => i > 0 && n <= minutes[i - 1])
  )
    return [
      "Enter 2, 5 or 7 departures in ascending order from 00:45 onward.",
      "กรอกเวลา 2, 5 หรือ 7 รอบตามลำดับ เริ่มตั้งแต่ 00:45 น.",
    ];
  if (
    !Number.isInteger(tour.durationMinutes) ||
    tour.durationMinutes < 60 ||
    tour.durationMinutes > maxTourDuration(tour.departures)
  )
    return [
      "Allow 60–1,200 minutes from pickup to return. Return by 23:44.",
      "กำหนด 60–1,200 นาทีจากเวลานัดรับและกลับภายใน 23:44 น.",
    ];
  const valid = (v: number | null, min: number, max: number) =>
    v === null ||
    (v >= min && v <= max && Math.abs(v * 100 - Math.round(v * 100)) < 1e-7);
  if (!valid(tour.baseFare, 0.01, 1000000) || !valid(tour.discount, 0, 100))
    return [
      "Check fare and discount (up to two decimals).",
      "ตรวจสอบราคาและส่วนลด ใช้ทศนิยมได้ไม่เกินสองตำแหน่ง",
    ];
  if (
    tour.gallery.length > 6 ||
    ![tour.image, ...tour.gallery].every((image) =>
      tourImagePattern.test(image),
    )
  )
    return ["Check the cover and gallery images.", "ตรวจสอบภาพปกและแกลเลอรี"];
  return null;
}
