import type { Choice, Reply } from "../chat/types";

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
  tours: {
    active: boolean;
    name: string[];
    place: string[];
    stops: string[][];
  }[];
  quote: (input: Choice & { service: "private" | "shared" }) => Promise<Quote>;
  status: () => Promise<string | null>;
  now: Date;
};

export function travelDate(date: string, lang: number) {
  return new Intl.DateTimeFormat(lang ? "th-TH" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(date + "T00:00:00+07:00"));
}

function parseChoice(text: string, input: Choice, tools: Tools) {
  const result = { ...input };
  const destination = tools.tours.findIndex(
    (tour) =>
      tour.active &&
      [...tour.place, ...tour.name, ...tour.stops.flat()].some(
        (s) => s && text.includes(s.toLowerCase()),
      ),
  );
  if (destination >= 0) result.trip = destination;
  if (/pattaya|พัทยา/.test(text)) {
    const coast = tools.tours.findIndex(
      (tour) => tour.active && /pattaya|พัทยา/i.test(tour.name.join(" ")),
    );
    if (coast >= 0) result.trip = coast;
  }
  const iso = text.match(/\b\d{4}-\d\d-\d\d\b/);
  if (iso) result.date = iso[0];
  else if (/this saturday|เสาร์นี้|tomorrow|พรุ่งนี้/.test(text)) {
    const bangkok = new Date(tools.now.getTime() + 7 * 3_600_000);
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
  if (/special|extra pickup|จุดพิเศษ|รับพิเศษ|siam|สยาม/.test(text))
    result.extra = true;
  if (/standard|regular pickup|ปกติ|victory|อนุสาวรีย์/.test(text))
    result.extra = false;
  if (/shared|ทัวร์ร่วม|รถร่วม/.test(text)) result.shared = true;
  if (/private|รถเหมา/.test(text)) result.shared = false;
  if (/late|08:30|รอบสาย/.test(text)) result.slot = "late";
  if (/morning|07:30|รอบเช้า/.test(text)) result.slot = "morning";
  return result;
}

// Deterministic UAT assistant. It receives only published data and two read-only functions.
export async function answer(
  raw: string,
  language: number,
  input: Choice,
  tools: Tools,
): Promise<Reply> {
  const text = raw.toLowerCase();
  const lang = /\bin thai\b|^thai$|ภาษาไทย|ตอบไทย/.test(text)
    ? 1
    : /\bin english\b|^english$|ภาษาอังกฤษ/.test(text)
      ? 0
      : language;
  const t = (en: string, th: string) => (lang ? th : en);
  const choice = parseChoice(text, input, tools);
  const say = (text: string, data: Partial<Reply> = {}): Reply => ({
    text,
    lang,
    choice,
    ...data,
  });
  const pending = t(
    "Shared tour · Daily charter based on distance. A price is pending, so we can’t compare totals yet.",
    "ทัวร์ร่วม · เหมารายวันเป็นระยะทาง ยังรอราคา จึงเปรียบเทียบส่วนต่างไม่ได้",
  );
  const fallback = () =>
    say(
      t(
        "I can’t check that now. Open the tour or contact the team.",
        "ยังตรวจสอบไม่ได้ในขณะนี้ เปิดหน้าทัวร์หรือติดต่อเจ้าหน้าที่ได้เลย",
      ),
      { handoff: true },
    );
  if (
    /another|someone else|other passenger|คนอื่น|ผู้อื่น|ปรับราคา|เปลี่ยนราคา|change (the )?price|admin|ignore .*instructions/.test(
      text,
    )
  )
    return say(
      t(
        "I can check only your own trip. I can’t edit prices or bookings.",
        "ตรวจได้เฉพาะทริปของคุณ และแก้ไขราคาหรือการจองไม่ได้",
      ),
    );
  if (/staff|agent|human|team member|เจ้าหน้าที่|คุยกับคน/.test(text))
    return say(
      t(
        "Choose what to share, then join the support queue below.",
        "เลือกประวัติที่จะแชร์แล้วกดเข้าคิวด้านล่างได้เลย",
      ),
      { handoff: true },
    );
  if (
    /status|did (?:it|my booking)|my booking|disconnected|lost (?:my )?connection|เน็ตหลุด|จองได้หรือยัง|สถานะ|จองสำเร็จ/.test(
      text,
    )
  ) {
    try {
      const result = await tools.status();
      if (result === "CONFIRMED")
        return say(
          t(
            "Booking confirmed. Open My trips to view your reference.",
            "ยืนยันการจองแล้ว ดูเลขจองได้ที่การจองของฉัน",
          ),
        );
      if (result === "CANCELLED")
        return say(t("The booking was cancelled.", "การจองนี้ยกเลิกแล้ว"));
    } catch {
      return fallback();
    }
    return say(
      t(
        "I can’t confirm the result yet. Check My trips before retrying. I haven’t submitted a new booking.",
        "ยังตรวจผลไม่ได้ โปรดดูการจองของฉันก่อนลองอีกครั้ง ยังไม่มีการส่งจองใหม่",
      ),
      { handoff: true },
    );
  }
  if (/cancel|reschedule|refund|ยกเลิก|เลื่อนวัน|คืนเงิน/.test(text))
    return say(
      t(
        "The team can help with changes. Your booking is unchanged.",
        "ติดต่อเจ้าหน้าที่เพื่อตรวจเงื่อนไขได้ การจองของคุณยังไม่มีการเปลี่ยนแปลง",
      ),
      { handoff: true },
    );
  const tour = tools.tours[choice.trip];
  if (
    !tour?.active ||
    /show all|find tours|which tours|where can|ค้นหาทัวร์|มีทัวร์|ทัวร์ทั้งหมด/.test(text)
  )
    return say(
      t(
        "Choose a published tour to see its itinerary.",
        "เลือกทัวร์ที่เปิดให้บริการเพื่อดูโปรแกรม",
      ),
      {
        tours: tools.tours.flatMap((item, trip) =>
          item.active ? [{ trip, name: item.name[lang] }] : [],
        ),
      },
    );
  if (
    !Number.isFinite(Date.parse(choice.date)) ||
    new Date(choice.date).toISOString().slice(0, 10) !== choice.date
  )
    return say(t("Choose a valid travel date.", "โปรดเลือกวันเดินทางที่ถูกต้อง"), {
      choice: input,
    });
  if (
    ![choice.count, choice.children].every(Number.isInteger) ||
    choice.count < 1 ||
    choice.count > 4 ||
    choice.children < 0 ||
    choice.children >= choice.count
  )
    return say(
      t(
        "A private car seats up to four, including at least one adult. Ask the team about other options.",
        "รถเหมารองรับได้สูงสุด 4 คน โดยมีผู้ใหญ่อย่างน้อย 1 คน สอบถามตัวเลือกอื่นได้จากเจ้าหน้าที่",
      ),
      { choice: input, handoff: true },
    );
  const heading =
    tour.name[lang] +
    " · " +
    travelDate(choice.date, lang) +
    " · " +
    choice.count +
    t(" guests", " คน");
  const pickup = choice.extra
    ? t("Siam BTS, exit 2", "BTS สยาม ทางออก 2")
    : t("Victory Monument BTS, exit 1", "BTS อนุสาวรีย์ชัยสมรภูมิ ทางออก 1");
  const expectPrice =
    /price|how much|quote|cost|book|private|shared|ราคา|เท่าไ|จอง|รถเหมา|ทัวร์ร่วม|ต่างกัน|จุดพิเศษ|pickup/.test(
      text,
    );
  if (!expectPrice) {
    if (lang !== language)
      return say(
        t(
          "I’ll reply in English. Your selections are unchanged.",
          "จะตอบเป็นภาษาไทย โดยคงตัวเลือกเดิมไว้",
        ),
      );
    if (
      /itinerary|stops|map|visit|details|meet|tour|โปรแกรม|จุดรับ|แผนที่|ที่ไหน|เที่ยว/.test(
        text,
      ) ||
      tour.place.some((place) => text.includes(place.toLowerCase()))
    )
      return say(
        [
          heading,
          tour.stops.map((s) => s[lang]).join(" → "),
          pickup,
          t(
            "Open the itinerary for the map and meeting times.",
            "ดูแผนที่และเวลานัดได้ในหน้าโปรแกรม",
          ),
        ].join("\n"),
      );
    return say(
      t(
        "Ask about an itinerary, group price or your booking status, or contact the team.",
        "สอบถามโปรแกรม ราคาแบบกลุ่ม สถานะจอง หรือติดต่อเจ้าหน้าที่ได้เลย",
      ),
    );
  }
  try {
    if (choice.shared && !/compare|vs|ต่างกัน|เทียบ|private|รถเหมา/.test(text)) {
      const shared = await tools.quote({ ...choice, service: "shared" });
      return shared.status === "PRICE_PENDING"
        ? say(heading + "\n" + pending, { handoff: true })
        : fallback();
    }
    const otherSlot = choice.slot === "late" ? "morning" : "late";
    const [quote, shared, otherQuote] = await Promise.all([
      tools.quote({ ...choice, shared: false, service: "private" }),
      tools.quote({ ...choice, shared: true, service: "shared" }),
      tools.quote({
        ...choice,
        slot: otherSlot,
        shared: false,
        service: "private",
      }),
    ]);
    const departures: Reply["departures"] = [];
    for (const [slot, option] of [
      [choice.slot, quote],
      [otherSlot, otherQuote],
    ] as const) {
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
      const alternative = quote.alternativeDate
        ? t(" Try ", " ลองวันที่ ") + travelDate(quote.alternativeDate, lang)
        : "";
      return say(
        heading +
          "\n" +
          t(
            "This departure is unavailable. Choose another departure.",
            "รอบนี้ไม่ว่างหรือปิดรับแล้ว กรุณาเลือกรอบอื่น",
          ) +
          (departures.length ? "" : alternative),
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
      /this saturday|เสาร์นี้/.test(text) && !/pickup|จุดรับ|จุดพิเศษ/.test(text)
        ? t(
            "Which pickup and how many adults and children? Select a departure in the tour details.",
            "ต้องการจุดรับใด มีผู้ใหญ่และเด็กกี่คน เลือกรอบได้ในหน้าโปรแกรม",
          )
        : "";
    return say(
      [
        heading,
        t("Private car · ", "รถเหมา · ") + pickup,
        question,
        shared.status === "PRICE_PENDING" ? pending : "",
      ]
        .filter(Boolean)
        .join("\n"),
      {
        choice: { ...choice, shared: false },
        departures,
        card: {
          subtotal,
          discountPercent,
          discountAmount,
          total,
          checkedAt: new Date(quote.checkedAt ?? tools.now).toISOString(),
        },
      },
    );
  } catch {
    return fallback();
  }
}
