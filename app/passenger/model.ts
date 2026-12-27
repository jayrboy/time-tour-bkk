export type Tour = {
  name: string[];
  place: string[];
  image: string;
  stops: string[][];
  active: boolean;
};
export type Config = {
  discount: number;
  discountEnabled: boolean;
  baseFare: number;
  extraFare: number;
  version: number;
  ai: boolean;
  chat: boolean;
  offline?: boolean;
  tours: Tour[];
};
export type Slot = "morning" | "late";
export type Choice = {
  trip: number;
  date: string;
  count: number;
  children: number;
  extra: boolean;
  shared: boolean;
  slot: Slot;
};
export type Fare = {
  baseFare: number;
  pickupFee: number;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  total: number;
};
export type Quote = Fare & {
  checkedAt: string;
  expiresAt: string;
  quoteId: string;
};
export type Availability = {
  available: boolean;
  status: string;
  date: string;
  alternativeDate?: string;
  error?: string;
};
export type Booking = Omit<Choice, "shared"> &
  Fare & {
    tourName?: string[];
    ref: string;
    service: "private" | "shared";
    status: "CONFIRMED" | "CANCELLED";
    payment: "UNPAID";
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
export function firstDeparture(now: Date): { minDate: string; slot: Slot } {
  const bangkok = new Date(now.getTime() + 7 * 3600000).toISOString();
  const date = bangkok.slice(0, 10),
    time = bangkok.slice(11, 16);
  if (time >= "07:45") return { minDate: dayAfter(date), slot: "morning" };
  return { minDate: date, slot: time >= "06:45" ? "late" : "morning" };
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
// Display-only estimate. The review and receipt always use the server's snapshot.
export function preview(config: Config, extra: boolean): Fare {
  const { baseFare } = config;
  const pickupFee = extra ? config.extraFare : 0;
  const discountPercent = config.discountEnabled ? config.discount : 0;
  const sub = Math.round(baseFare * 100) + Math.round(pickupFee * 100);
  const discount = Math.floor(
    (sub * Math.round(discountPercent * 100) + 5000) / 10000,
  );
  return {
    baseFare,
    pickupFee,
    subtotal: sub / 100,
    discountPercent,
    discountAmount: discount / 100,
    total: (sub - discount) / 100,
  };
}
export function availabilityKey({
  date,
  count,
  shared,
  slot,
}: Pick<Choice, "date" | "count" | "shared" | "slot">) {
  return [date, count, shared, slot].join(":");
}
export const rowTimes = (slot: Slot) =>
  slot === "late"
    ? { meetTime: "08:00", departureTime: "08:30", returnTime: "19:00" }
    : { meetTime: "07:00", departureTime: "07:30", returnTime: "18:00" };

export type Point = [number, number];
export type Stop = {
  name: string;
  time: string;
  description: string;
  point: Point;
};
export function pickup(extra: boolean, lang: number) {
  const t = tr(lang);
  return extra
    ? {
        name: t("Siam BTS, Exit 2", "BTS สยาม ทางออก 2"),
        point: [13.7456, 100.5343] as Point,
      }
    : {
        name: t("Victory Monument BTS, Exit 1", "BTS อนุสาวรีย์ชัยสมรภูมิ ทางออก 1"),
        point: [13.7627, 100.5373] as Point,
      };
}
export const mapURL = (point: Point) =>
  "https://www.google.com/maps/search/?api=1&query=" + point.join(",");
export const photo = (tour: Tour) =>
  ({
    thailand: "/ayutthaya.webp",
    sea: "/pattaya.webp",
    bangkok: "/bangkok.jpg",
  })[tour.image] ?? "/bangkok.jpg";

// Sample itinerary locations, in display order. They are never used to calculate fares.
export const locations: Point[][] = [
  [
    [14.3568, 100.5677],
    [14.3558, 100.5583],
    [14.3557, 100.5743],
    [14.3431, 100.5417],
  ],
  [
    [13.7465, 100.4928],
    [13.7437, 100.4888],
    [13.7464, 100.4908],
    [13.7396, 100.5101],
  ],
  [
    [12.9383, 100.8832],
    [12.9203, 100.8637],
    [12.9167, 100.8685],
    [12.8904, 100.8749],
  ],
];
export function itinerary(
  tour: Tour,
  trip: number,
  extra: boolean,
  slot: Slot,
  lang: number,
): Stop[] {
  const t = tr(lang);
  const origin = pickup(extra, lang);
  const { meetTime, departureTime, returnTime } = rowTimes(slot);
  const times =
    slot === "late"
      ? ["10:00–11:30", "12:00–13:00", "13:15–14:30", "15:00–17:00"]
      : ["09:00–10:30", "11:00–12:00", "12:15–13:30", "14:00–16:00"];
  const activities =
    [
      [
        t(
          "Walk among the brick ruins and look for the Buddha head in tree roots.",
          "เดินชมซากโบราณสถานและเศียรพระในรากไม้",
        ),
        t("Visit the three royal chedis.", "ชมเจดีย์หลวงสามองค์"),
        t(
          "Explore the riverside temple before the journey back.",
          "ชมวัดริมแม่น้ำก่อนเดินทางกลับ",
        ),
      ],
      [
        t(
          "See the reclining Buddha and temple courtyards.",
          "ชมพระนอนและลานวัด",
        ),
        t(
          "Explore the riverside temple and its tiled spires.",
          "ชมปรางค์ประดับกระเบื้องริมแม่น้ำ",
        ),
        t(
          "Walk the market streets and sample local snacks.",
          "เดินชมตลาดและชิมอาหารท้องถิ่น",
        ),
      ],
      [
        t("Stroll along the beachfront.", "เดินเล่นริมชายหาด"),
        t("Take in the panoramic view of Pattaya Bay.", "ชมวิวอ่าวพัทยาจากมุมสูง"),
        t(
          "Enjoy free time by the water before departure.",
          "พักผ่อนริมทะเลตามอัธยาศัยก่อนกลับ",
        ),
      ],
    ][trip] ?? [];
  const stops = tour.stops.map((s) => s[lang] || s[0]);
  const points = locations[trip] ?? locations[0];
  return [
    {
      ...origin,
      time: meetTime + "–" + departureTime,
      description: t(
        "Meet your driver at street level by the exit sign.",
        "พบคนขับที่ป้ายทางออกระดับถนน",
      ),
    },
    {
      name: stops[0],
      point: points[0],
      time: times[0],
      description: activities[0],
    },
    {
      name: stops[1],
      point: points[1],
      time: times[1],
      description: activities[1],
    },
    {
      name: t("Lunch break", "พักรับประทานอาหารกลางวัน"),
      point: points[2],
      time: times[2],
      description: t(
        "Choose a nearby restaurant. Lunch is at your own expense.",
        "เลือกร้านใกล้เคียงและชำระค่าอาหารเอง",
      ),
    },
    {
      name: stops[2],
      point: points[3],
      time: times[3],
      description: activities[2],
    },
    {
      ...origin,
      time: returnTime,
      description: t(
        "Estimated return to the same pickup point.",
        "กลับถึงจุดนัดพบเดิมโดยประมาณ",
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
