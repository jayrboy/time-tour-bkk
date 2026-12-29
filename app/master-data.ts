export type MasterItem = { id: string; name: string[]; active: boolean };
export type Pickup = MasterItem & {
  point: [number, number];
  extra: boolean;
  bangkok: boolean;
};

export const defaultProvinces: MasterItem[] = [
  ["ayutthaya", "Ayutthaya", "อยุธยา"],
  ["bangkok", "Bangkok", "กรุงเทพฯ"],
  ["chon-buri", "Chon Buri", "ชลบุรี"],
  ["prachuap-khiri-khan", "Prachuap Khiri Khan", "ประจวบคีรีขันธ์"],
  ["nakhon-nayok", "Nakhon Nayok", "นครนายก"],
  ["ratchaburi", "Ratchaburi", "ราชบุรี"],
  ["kanchanaburi", "Kanchanaburi", "กาญจนบุรี"],
  ["nakhon-pathom", "Nakhon Pathom", "นครปฐม"],
  ["chachoengsao", "Chachoengsao", "ฉะเชิงเทรา"],
  ["samut-prakan", "Samut Prakan", "สมุทรปราการ"],
  ["nonthaburi", "Nonthaburi", "นนทบุรี"],
].map(([id, en, th]) => ({ id, name: [en, th], active: true }));
export const defaultPickups: Pickup[] = [
  {
    id: "0",
    name: ["Victory Monument BTS, Exit 1", "BTS อนุสาวรีย์ชัยสมรภูมิ ทางออก 1"],
    point: [13.7627, 100.5373],
    active: true,
    bangkok: true,
    extra: false,
  },
  {
    id: "1",
    name: ["Siam BTS, Exit 2", "BTS สยาม ทางออก 2"],
    point: [13.7456, 100.5343],
    active: true,
    bangkok: true,
    extra: false,
  },
  {
    id: "hotel",
    name: ["Bangkok hotel or address", "โรงแรมหรือที่อยู่ในกรุงเทพฯ"],
    point: [13.7563, 100.5018],
    active: true,
    bangkok: true,
    extra: false,
  },
];

export const pickupIdFor = ({
  pickupId,
  extra,
}: {
  pickupId?: string;
  extra: boolean;
}) => pickupId ?? (extra ? "1" : "0");
export function masterValidation(
  provinces: MasterItem[],
  pickups: Pickup[],
  tours: { provinceId?: string; active: boolean; kind?: string }[],
): string[] | null {
  for (const list of [provinces, pickups]) {
    if (list.length > 100 || !list.some((r) => r.active))
      return [
        "Keep at least one active entry and no more than 100 entries per list.",
        "แต่ละรายการต้องเปิดใช้อย่างน้อย 1 ตัวเลือก และมีได้ไม่เกิน 100 ตัวเลือก",
      ];
    if (
      list.some(
        (r) =>
          r.name.length !== 2 ||
          r.name.some((n) => !n.trim() || n.trim().length > 160),
      )
    )
      return [
        "Enter both names, up to 160 characters each.",
        "กรอกชื่อทั้งสองภาษา ภาษาละไม่เกิน 160 ตัวอักษร",
      ];
    if (new Set(list.map((r) => r.id)).size !== list.length)
      return ["Duplicate code.", "รหัสซ้ำกัน"];
    for (const i of [0, 1]) {
      const names = list
        .filter((r) => r.active)
        .map((r) => r.name[i].trim().toLowerCase());
      if (new Set(names).size !== names.length)
        return [
          "Active names must be unique in each language.",
          "ชื่อที่เปิดใช้ต้องไม่ซ้ำกันในแต่ละภาษา",
        ];
    }
  }
  if (
    tours.some((t) => t.active && t.kind === "airport") &&
    !pickups.some((p) => p.id === "hotel" && p.active)
  )
    return [
      "Keep hotel pickup active for airport transfers.",
      "ต้องเปิดจุดรับที่โรงแรมเมื่อเปิดขายบริการไปสนามบิน",
    ];
  if (
    pickups.some(
      (p) => (p.bangkok && p.extra) || (p.id === "hotel" && !p.bangkok),
    )
  )
    return ["Bangkok pickups are free.", "ไม่คิดค่ารับเพิ่มภายในกรุงเทพฯ"];
  if (
    pickups.some(
      ({ point: [lat, lng] }) => !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180),
    )
  )
    return ["Check pickup coordinates.", "ตรวจสอบพิกัดจุดรับ"];
  if (
    tours.some(
      (tour) =>
        !tour.provinceId ||
        !provinces.some(
          (p) => p.id === tour.provinceId && (!tour.active || p.active),
        ),
    )
  )
    return [
      "Move or close linked tours before disabling their province.",
      "ย้ายหรือปิดขายทัวร์ที่เชื่อมกับจังหวัดก่อนปิดใช้งานจังหวัดนั้น",
    ];
  return null;
}
