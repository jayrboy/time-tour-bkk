import type { Choice, Reply } from "../chat/types";
import { defaultPickups, pickupIdFor, type Pickup } from "../master-data";
import { tourTimes, tourSlots, type CatalogTour } from "../tour-catalog";
import { calendarDate, duration, validDay } from "../passenger/model";
import { pickupPaymentPercent } from "../fares";
import { marketPlan } from "../trips";

export const travelDate = calendarDate;

type Quote = {
  status: string;
  available?: boolean;
  subtotal?: number;
  discountAmount?: number;
  discountPercent?: number;
  total?: number;
  checkedAt?: string | Date | number;
  alternativeDate?: string;
  meetTime?: string;
  departureTime?: string;
  returnTime?: string;
};
type Tools = {
  pickups?: Pickup[];
  tours: CatalogTour[];
  quote: (input: Choice & { service: "private" }) => Promise<Quote>;
  status: () => Promise<string | null>;
  now: Date;
};

function contains(text: string, value: string) {
  const name = value.toLowerCase().trim();
  if (!name) return false;
  const i = text.indexOf(name);
  if (i < 0) return false;
  // Short names like "A" must not match the middle of another word.
  return (
    !(/^[a-z0-9]/.test(name) && /[a-z0-9]/.test(text.charAt(i - 1))) &&
    !(/[a-z0-9]$/.test(name) && /[a-z0-9]/.test(text.charAt(i + name.length)))
  );
}

function namedPickup(text: string, pickups: Pickup[]) {
  const names = pickups.flatMap((item) =>
    item.name.map((s) => ({ item, name: s.trim().toLowerCase() })),
  );
  const match = names
    .filter(({ name }) => contains(text, name))
    .sort(
      (a, b) =>
        b.name.length - a.name.length ||
        Number(b.item.active) - Number(a.item.active),
    )[0];
  if (match) return match;
  const alias = text.match(
    /\bsiam\b(?! square)|\bvictory\b|สยาม(?!สแควร์)|อนุสาวรีย์|\bhotel\b|โรงแรม/,
  )?.[0];
  if (!alias) return;
  const item = pickups.find((p) =>
    p.name.some((word) => contains(word.toLowerCase(), alias)),
  );
  if (item) return { item, name: alias };
}

function selectPickup(text: string, input: Choice, pickups: Pickup[]) {
  const named = namedPickup(text, pickups);
  if (named)
    return {
      item: named.item.active ? named.item : undefined,
      mentioned: true,
      text: text.replace(named.name, " "),
    };
  const extra = /\bspecial\b|extra pickup|จุดพิเศษ|รับพิเศษ/.test(text)
    ? true
    : /\bstandard\b|regular pickup|ปกติ/.test(text)
      ? false
      : undefined;
  const current = pickups.find((p) => p.active && p.id === pickupIdFor(input));
  const item =
    extra === undefined || current?.extra === extra
      ? current
      : pickups.find((p) => p.active && p.extra === extra);
  return { item, mentioned: extra !== undefined, text };
}

function published(tour: CatalogTour) {
  return tour.active && !tour.archived;
}

function parseChoice(
  text: string,
  input: Choice,
  tours: CatalogTour[],
  now: Date,
) {
  const result = { ...input };
  const market =
    /ayothaya floating market|ตลาดน้ำอโยธยา|หลวงพ่อโต|วัดพนัญเชิง|luang pho to|wat phanan choeng/.test(
      text,
    );
  const destination = text
    .match(/koh? kret|เกาะเกร็ด|ancient city|muang boran|เมืองโบราณ/)?.[0]
    ?.replace("koh kret", "ko kret");
  const alias =
    text.match(/suvarnabhumi|สุวรรณภูมิ|airport|สนามบิน/)?.[0] ??
    destination ??
    text.match(/hua hin|หัวหิน|pattaya|พัทยา|bang saen|บางแสน|กรุงเทพ/)?.[0];
  const routes = tours
    .flatMap((tour, trip) => {
      if (!published(tour)) return [];
      const names = [
        ...tour.name,
        ...tour.place,
        ...tour.stops.flat(),
        ...(tour.plans ?? []).flatMap((p) => [...p.name, ...p.stops.flat()]),
      ];
      const matched = names.filter((s) => contains(text, s));
      if (market && tour.plans?.some((p) => p.id === marketPlan.id))
        matched.push(marketPlan.id);
      const named =
        alias && tour.name.some((s) => s.toLowerCase().includes(alias));
      if (named) matched.push(alias);
      if (!matched.length) return [];
      const airport =
        tour.kind === "airport" &&
        /suvarnabhumi|สุวรรณภูมิ|airport|สนามบิน/.test(text);
      // Suvarnabhumi and Ancient City share a province. Prefer the explicit destination.
      return [
        {
          trip,
          score:
            airport || (named && alias === destination)
              ? Infinity
              : Math.max(...matched.map((s) => s.length)),
        },
      ];
    })
    .sort((a, b) => b.score - a.score);
  if (routes.length && routes[0].trip !== input.trip) {
    result.trip = routes[0].trip;
    delete result.planId;
    delete result.days;
    delete result.largeBags;
  }
  const tour = tours[result.trip];
  const plan = tour?.plans?.find(
    (p) =>
      (p.id === marketPlan.id &&
        (market || /ตลาดน้ำ|floating market/.test(text))) ||
      [...p.name, ...p.stops.flat()].some(
        (s) => contains(text, s) && !tour.stops.flat().includes(s),
      ),
  );
  if (plan) result.planId = plan.id;
  else if (/main plan|แผนหลัก/.test(text)) delete result.planId;
  const iso = text.match(/\b\d{4}-\d\d-\d\d\b/);
  if (iso) result.date = iso[0];
  else if (/this saturday|เสาร์นี้|tomorrow|พรุ่งนี้/.test(text)) {
    const bangkok = new Date(now.getTime() + 7 * 3_600_000);
    const days = /tomorrow|พรุ่งนี้/.test(text)
      ? 1
      : (6 - bangkok.getUTCDay() + 7) % 7;
    bangkok.setUTCDate(bangkok.getUTCDate() + days);
    result.date = bangkok.toISOString().slice(0, 10);
  }
  const number = (pattern: RegExp) => {
    const match = text.match(pattern);
    return match ? Number(match[1] ?? match[2]) : undefined;
  };
  const adult = number(/ผู้ใหญ่\s*(-?\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)\s*adults?/);
  const child = number(
    /เด็ก\s*(-?\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)\s*(?:child(?:ren)?|kids?)/,
  );
  const total = number(
    /(-?\d+(?:\.\d+)?)\s*(?:คน|people|guests?|passengers?|persons?|pax)/,
  );
  if (adult !== undefined || child !== undefined) {
    result.children = child ?? 0;
    result.count = (adult ?? input.count - input.children) + result.children;
  } else if (total !== undefined) {
    result.count = total;
    result.children = 0;
  }
  const days = number(/(-?\d+(?:\.\d+)?)\s*(?:days?\b|วัน)/);
  if (days !== undefined) result.days = days;
  else
    result.days =
      tour?.kind === "airport"
        ? 1
        : Math.max(tour?.minDays ?? 1, result.days ?? 1);
  const slots = tourSlots(tour);
  const time = slots.find((s) =>
    text.includes(tourTimes(s, tour).departureTime),
  );
  if (time) result.slot = time;
  else if (/\blate\b|รอบสาย/.test(text)) result.slot = "late";
  else if (/morning|รอบเช้า/.test(text) || !slots.includes(result.slot))
    result.slot = "morning";
  return result;
}

// The existing settings.ai flag controls automatic replies, including local rules.
// External providers must also be explicitly enabled for this deployment.
export function chatAssistant(provider?: typeof rulesAnswer) {
  if (process.env.TTB_AI_ENABLED !== "true")
    return { answer: rulesAnswer, status: "Off · Local rules" };
  if (!provider)
    return { answer: rulesAnswer, status: "No provider · Local rules" };
  return { answer: provider, status: "Enabled" };
}

export function answer(...args: Parameters<typeof rulesAnswer>) {
  return chatAssistant().answer(...args);
}

// Only the reply is in English. The passenger's UI and support language stay independent.
async function rulesAnswer(
  raw: string,
  _language: number,
  input: Choice,
  tools: Tools,
): Promise<Reply> {
  const text = raw.toLowerCase();
  const pickups = tools.pickups ?? defaultPickups;
  const selected = selectPickup(text, input, pickups);
  const choice = parseChoice(selected.text, input, tools.tours, tools.now);
  const tour = tools.tours[choice.trip];
  const airport = tour?.kind === "airport";
  const point = airport
    ? pickups.find((p) => p.id === "hotel" && p.active)
    : selected.item;
  if (point) {
    choice.pickupId = point.id;
    choice.extra = point.extra;
  }
  // Parsed numbers and dates are untrusted even for support or status intents.
  // Never return a malformed selection to the handoff or the next chat request.
  const usable =
    validDay(choice.date) &&
    Number.isInteger(choice.count) &&
    choice.count >= 1 &&
    choice.count <= 100 &&
    Number.isInteger(choice.children) &&
    choice.children >= 0 &&
    choice.children < choice.count &&
    Number.isInteger(choice.days) &&
    (choice.days ?? 0) >= 1 &&
    (choice.days ?? 0) <= 7;
  const say = (text: string, data: Partial<Reply> = {}): Reply => ({
    text,
    lang: 0,
    choice: usable ? choice : input,
    ...data,
  });
  const fallback = () =>
    say("I can’t check that now. Open the tour or contact the team.", {
      handoff: true,
    });
  if (
    /another passenger|someone else|other passenger|คนอื่น|ผู้อื่น|ปรับราคา|เปลี่ยนราคา|change (the )?price|admin|ignore .*instructions/.test(
      text,
    )
  )
    return say(
      "I can check only your own trip. I can’t edit prices or bookings.",
    );
  if (/staff|agent|human|team member|เจ้าหน้าที่|คุยกับคน/.test(text))
    return say("Choose what to share, then join the support queue below.", {
      handoff: true,
    });
  if (
    /status|did (?:it|my booking)|my booking|disconnected|lost (?:my )?connection|เน็ตหลุด|จองได้หรือยัง|สถานะ|จองสำเร็จ/.test(
      text,
    )
  ) {
    try {
      const result = await tools.status();
      if (result === "CONFIRMED")
        return say("Booking confirmed. Open My trips to view your reference.");
      if (result === "CANCELLED") return say("The booking was cancelled.");
    } catch {
      return fallback();
    }
    return say(
      "I can’t confirm the result yet. Check My trips before retrying. I haven’t submitted a new booking.",
      { handoff: true },
    );
  }
  if (/cancel|reschedule|refund|ยกเลิก|เลื่อนวัน|คืนเงิน/.test(text))
    return say("The team can help with changes. Your booking is unchanged.", {
      handoff: true,
    });
  if (/shared|ทัวร์ร่วม|รถร่วม/.test(text))
    return say(
      "Only private cars are available. Ask for a private car price to continue.",
    );
  if (
    !tour ||
    !published(tour) ||
    /show all|find tours|which tours|where can (?:we|i) (?:go|travel)|ค้นหาทัวร์|มีทัวร์|ทัวร์ทั้งหมด/.test(
      text,
    )
  )
    return say("Choose a tour to see its itinerary.", {
      tours: tools.tours
        .flatMap((item, trip) =>
          published(item) ? [{ trip, name: item.name[0] }] : [],
        )
        .sort(
          (a, b) =>
            (tools.tours[a.trip].order ?? a.trip) -
            (tools.tours[b.trip].order ?? b.trip),
        ),
    });
  if (!validDay(choice.date))
    return say("Choose a valid travel date.", { choice: input });
  const limit = tour.maxPassengers ?? 4;
  if (
    ![choice.count, choice.children].every(Number.isInteger) ||
    choice.count < 1 ||
    choice.count > limit ||
    choice.children < 0 ||
    choice.children >= choice.count
  )
    return say(
      "This tour takes up to " +
        limit +
        " passengers, including at least one adult. Ask the team about other options.",
      { choice: input, handoff: true },
    );
  const days = choice.days ?? 1;
  const minimum = tour.minDays ?? 1;
  if (!Number.isInteger(days) || days < minimum || days > (airport ? 1 : 7))
    return say(
      airport
        ? "Airport transfers are one way. Select a single travel date."
        : tour.name[0] +
            " requires " +
            minimum +
            " to 7 days. Choose a trip length before checking prices.",
      { choice: { ...choice, days: minimum } },
    );
  const plan = tour.plans?.find((p) => p.id === choice.planId);
  if (choice.planId && !plan)
    return say(
      "That itinerary is no longer available. Choose a new one on the tour page.",
      { choice: { ...choice, planId: undefined } },
    );
  const heading = [
    tour.name[0],
    plan?.name[0],
    travelDate(choice.date, 0),
    choice.count + (choice.count === 1 ? " guest" : " guests"),
    days + (days === 1 ? " day" : " days"),
  ]
    .filter(Boolean)
    .join(" · ");
  const available = pickups.filter((p) => p.active).map((p) => p.name[0]);
  if (!point)
    return say(
      [
        "That pickup is unavailable. Choose an active pickup point.",
        ...available,
      ].join("\n"),
      { choice: input },
    );
  const pickup = "Pickup · " + point.name[0];
  const terms = [
    airport
      ? "One-way airport transfer. Enter your Bangkok hotel address and up to 2 large bags on the booking form. Travel time depends on traffic."
      : duration(tour, 0) +
        " per day including hotel drop-off. Expressway tolls, tollway charges and parking are extra.",
    tour.description?.[0] && !airport ? tour.description[0] : "",
    `Pay ${pickupPaymentPercent}% of the total at pickup.`,
  ]
    .filter(Boolean)
    .join(" ");
  if (
    /pickup (?:points|options)|where.*pick|จุดรับ.*(ไหน|อะไร)|รับที่ไหน/.test(text)
  )
    return say(
      airport ? terms : ["Available pickup points", ...available].join("\n"),
    );
  if (
    !/price|how much|quote|cost|book|private|discount|ราคา|เท่าไ|จอง|รถเหมา|ส่วนลด|จุดพิเศษ/.test(
      text,
    )
  ) {
    if (
      /itinerary|stops|map|visit|details|meet|tour|plan|days?|duration|hours?|pickup|included|tolls?|parking|airport|payment|pay|bags?|luggage|tickets?|โปรแกรม|จุดรับ|แผนที่|ที่ไหน|เที่ยว|กี่วัน|ชั่วโมง|ค่าจอด|ทางด่วน|สนามบิน|จ่าย|ชำระ|กระเป๋า|ค่าตั๋ว/.test(
        text,
      ) ||
      selected.mentioned ||
      plan ||
      choice.trip !== input.trip ||
      tour.place.some((place) => contains(text, place))
    )
      return say(
        [
          heading,
          (plan ?? tour).stops.map((s) => s[0]).join(" → "),
          pickup,
          terms,
          ...(tour.plans ?? [])
            .filter((p) => p.id !== plan?.id)
            .map((p) => "Alternative · " + p.name[0]),
          "Open the itinerary for the map and meeting times.",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    return say(
      "I reply in English. Ask me about an itinerary, group price or your booking status, or contact the team.",
    );
  }
  try {
    const options = await Promise.all(
      tourSlots(tour).map(async (slot) => ({
        slot,
        option: await tools.quote({ ...choice, slot, service: "private" }),
      })),
    );
    const quote = options.find((o) => o.slot === choice.slot)?.option;
    if (!quote) return fallback();
    const departures: Reply["departures"] = [];
    for (const { slot, option } of options) {
      const { meetTime, departureTime, returnTime } = option;
      if (
        option.status === "OK" &&
        option.available &&
        meetTime &&
        departureTime &&
        returnTime
      )
        departures.push({ slot, meetTime, departureTime, returnTime });
    }
    if (quote.status !== "OK" || !quote.available) {
      const alternative =
        quote.alternativeDate && !departures.length
          ? " Try " + travelDate(quote.alternativeDate, 0)
          : "";
      return say(
        heading +
          "\nThis departure is unavailable. Choose another departure." +
          alternative,
        { handoff: !departures.length, departures },
      );
    }
    const { subtotal, discountAmount, discountPercent, total } = quote;
    if (
      typeof subtotal !== "number" ||
      typeof discountAmount !== "number" ||
      typeof discountPercent !== "number" ||
      typeof total !== "number"
    )
      return fallback();
    const question =
      /this saturday|เสาร์นี้/.test(text) &&
      !selected.mentioned &&
      !/pickup|จุดรับ|จุดพิเศษ/.test(text)
        ? "Which pickup and how many adults and children? Select a departure in the tour details."
        : "";
    return say([heading, pickup, terms, question].filter(Boolean).join("\n"), {
      departures,
      card: {
        subtotal,
        discountPercent,
        discountAmount,
        total,
        checkedAt: new Date(quote.checkedAt ?? tools.now).toISOString(),
      },
    });
  } catch {
    return fallback();
  }
}
