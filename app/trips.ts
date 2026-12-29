import { defaultProvinces } from "./master-data";

// Stable numeric IDs are the positions in this list. Add new destinations at the end.
type Stop = [string, string, number, number];
function route(names: string[], stops: Stop[]) {
  return {
    name: names,
    stops: stops.map(([en, th]) => [en, th]),
    points: stops.map(([, , lat, lng]): [number, number] => [lat, lng]),
  };
}
function trip(
  province: string,
  image: string,
  names: string[],
  stops: Stop[],
  alternative?: [string[], Stop[]],
) {
  const entry = defaultProvinces.find((p) => p.id === province)!;
  return {
    ...route(names, stops),
    image,
    provinceId: entry.id,
    place: entry.name,
    plans: alternative ? [{ id: "alternate", ...route(...alternative) }] : [],
  };
}
export const marketPlan = {
  id: "ayothaya-market",
  ...route(
    ["Luang Pho To + Floating Market", "ไหว้หลวงพ่อโต + ตลาดน้ำอโยธยา"],
    [
      [
        "Luang Pho To at Wat Phanan Choeng",
        "หลวงพ่อโต วัดพนัญเชิงวรวิหาร",
        14.3439,
        100.579,
      ],
      ["Ayothaya Floating Market", "ตลาดน้ำอโยธยา", 14.3589, 100.5932],
      ["Wat Mahathat", "วัดมหาธาตุ", 14.3568, 100.5677],
      ["Wat Chaiwatthanaram", "วัดไชยวัฒนาราม", 14.3431, 100.5417],
    ],
  ),
};
export const marketGallery = [
  "/api/covers/phanan-choeng",
  "/api/covers/ayothaya-market",
];

const ayutthaya = trip(
  "ayutthaya",
  "thailand",
  ["Ayutthaya Heritage Tour", "เที่ยวเมืองเก่าอยุธยา"],
  [
    ["Wat Mahathat", "วัดมหาธาตุ", 14.3568, 100.5677],
    ["Wat Phra Si Sanphet", "วัดพระศรีสรรเพชญ์", 14.3558, 100.5583],
    ["Wat Chaiwatthanaram", "วัดไชยวัฒนาราม", 14.3431, 100.5417],
  ],
  [
    ["Palaces and temples", "พระราชวังและวัดเก่า"],
    [
      ["Bang Pa-In Palace", "พระราชวังบางปะอิน", 14.232, 100.578],
      ["Wat Yai Chai Mongkhon", "วัดใหญ่ชัยมงคล", 14.3453, 100.5923],
    ],
  ],
);
export const trips = [
  {
    ...ayutthaya,
    plans: [...ayutthaya.plans, marketPlan],
    gallery: marketGallery,
  },
  trip(
    "bangkok",
    "bangkok",
    ["Bangkok & Chinatown", "กรุงเทพฯ และเยาวราช"],
    [
      ["Wat Pho", "วัดโพธิ์", 13.7465, 100.4928],
      ["Wat Arun", "วัดอรุณ", 13.7437, 100.4888],
      ["Chinatown", "เยาวราช", 13.7396, 100.5101],
    ],
    [
      ["Parks and shopping", "สวนสาธารณะและย่านช้อปปิ้ง"],
      [
        ["Lumphini Park", "สวนลุมพินี", 13.7306, 100.5418],
        ["Siam Square", "สยามสแควร์", 13.745, 100.533],
        ["ICONSIAM", "ไอคอนสยาม", 13.7264, 100.51],
      ],
    ],
  ),
  trip(
    "chon-buri",
    "sea",
    ["Pattaya Coast Escape", "พักผ่อนริมทะเลพัทยา"],
    [
      ["Pattaya Beach", "หาดพัทยา", 12.9383, 100.8832],
      ["Pratumnak viewpoint", "จุดชมวิวเขาพระตำหนัก", 12.9203, 100.8637],
      ["Jomtien Beach", "หาดจอมเทียน", 12.8904, 100.8749],
    ],
    [
      ["Temples and coastline", "วัดและชายฝั่ง"],
      [
        ["Big Buddha Temple", "วัดพระใหญ่", 12.9169, 100.8685],
        ["Dongtan Beach", "หาดดงตาล", 12.9045, 100.861],
      ],
    ],
  ),
  trip(
    "prachuap-khiri-khan",
    "/api/covers/hua-hin",
    ["Hua Hin by the sea", "เที่ยวหัวหินริมทะเล"],
    [
      ["Hua Hin Railway Station", "สถานีรถไฟหัวหิน", 12.5678, 99.9546],
      ["Hua Hin Beach", "หาดหัวหิน", 12.568, 99.963],
      ["Khao Takiab", "เขาตะเกียบ", 12.514, 99.981],
    ],
    [
      ["Hills and gardens", "ชมวิวและสวน"],
      [
        ["Khao Hin Lek Fai", "เขาหินเหล็กไฟ", 12.567, 99.944],
        ["Rajabhakti Park", "อุทยานราชภักดิ์", 12.502, 99.963],
      ],
    ],
  ),
  trip(
    "nakhon-nayok",
    "/api/covers/nakhon-nayok",
    ["Nakhon Nayok nature trip", "เที่ยวน้ำตกนครนายก"],
    [
      ["Khun Dan Prakan Chon Dam", "เขื่อนขุนด่านปราการชล", 14.315, 101.322],
      ["Nang Rong Waterfall", "น้ำตกนางรอง", 14.327, 101.31],
    ],
    [
      ["Waterfalls and gardens", "น้ำตกและสวน"],
      [
        ["Wang Takhrai", "วังตะไคร้", 14.325, 101.302],
        ["Sarika Waterfall", "น้ำตกสาริกา", 14.341, 101.256],
      ],
    ],
  ),
  trip(
    "ratchaburi",
    "/api/covers/ratchaburi",
    ["Ratchaburi markets", "ตลาดน้ำราชบุรี"],
    [
      ["Damnoen Saduak Floating Market", "ตลาดน้ำดำเนินสะดวก", 13.5197, 99.9597],
      ["Ratchaburi National Museum", "พิพิธภัณฑสถานแห่งชาติ ราชบุรี", 13.538, 99.818],
    ],
    [
      ["Old town and stone park", "เมืองเก่าและอุทยานหิน"],
      [
        ["Wat Mahathat", "วัดมหาธาตุวรวิหาร", 13.541, 99.814],
        ["Khao Ngu Stone Park", "อุทยานหินเขางู", 13.568, 99.773],
      ],
    ],
  ),
  trip(
    "kanchanaburi",
    "/api/covers/kanchanaburi",
    ["Kanchanaburi & the River Kwai", "กาญจนบุรีและแม่น้ำแคว"],
    [
      ["Bridge over the River Kwai", "สะพานข้ามแม่น้ำแคว", 14.0416, 99.5039],
      ["Kanchanaburi Skywalk", "สกายวอล์กกาญจนบุรี", 14.021, 99.525],
      ["Erawan Waterfall", "น้ำตกเอราวัณ", 14.375, 99.144],
    ],
    [
      ["History by rail", "เส้นทางรถไฟสายประวัติศาสตร์"],
      [
        ["Kanchanaburi War Cemetery", "สุสานทหารสัมพันธมิตรดอนรัก", 14.032, 99.526],
        ["Tham Krasae Bridge", "สะพานถ้ำกระแซ", 14.105, 99.167],
      ],
    ],
  ),
  trip(
    "nakhon-pathom",
    "/api/covers/nakhon-pathom",
    ["Nakhon Pathom heritage", "นครปฐมและองค์พระปฐมเจดีย์"],
    [
      ["Phra Pathom Chedi", "องค์พระปฐมเจดีย์", 13.8196, 100.06],
      ["Sanam Chandra Palace", "พระราชวังสนามจันทร์", 13.819, 100.041],
    ],
    [
      ["Riverside markets", "ตลาดริมน้ำ"],
      [
        ["Don Wai Market", "ตลาดดอนหวาย", 13.77, 100.284],
        ["Wat Rai Khing", "วัดไร่ขิง", 13.743, 100.259],
      ],
    ],
  ),
  trip(
    "chachoengsao",
    "/api/covers/chachoengsao",
    ["Chachoengsao riverside temples", "ไหว้พระฉะเชิงเทรา"],
    [
      ["Wat Sothon", "วัดโสธรวรารามวรวิหาร", 13.673, 101.067],
      ["Wat Saman Rattanaram", "วัดสมานรัตนาราม", 13.701, 101.141],
    ],
    [
      ["A walk through the old markets", "เดินตลาดเก่า"],
      [
        ["Ban Mai Market", "ตลาดบ้านใหม่", 13.7, 101.088],
        ["Khlong Suan Market", "ตลาดคลองสวน", 13.66, 100.953],
      ],
    ],
  ),
  trip(
    "samut-prakan",
    "/api/covers/suvarnabhumi",
    ["Bangkok hotel to Suvarnabhumi Airport", "โรงแรมกรุงเทพฯ ไปสนามบินสุวรรณภูมิ"],
    [
      [
        "Suvarnabhumi Airport · Departures",
        "สนามบินสุวรรณภูมิ อาคารผู้โดยสารขาออก",
        13.692,
        100.751,
      ],
    ],
  ),
  trip(
    "chon-buri",
    "/api/covers/bang-saen",
    ["Bang Saen seaside", "บางแสนและเขาสามมุข"],
    [
      ["Bang Saen Beach", "หาดบางแสน", 13.284, 100.914],
      ["Khao Sam Muk", "เขาสามมุข", 13.313, 100.904],
      ["Ang Sila Market", "ตลาดอ่างศิลา", 13.335, 100.925],
    ],
    [
      ["Coastal walk", "เดินเล่นริมทะเล"],
      [
        ["Wonnapha Beach", "หาดวอนนภา", 13.27, 100.924],
        ["Laem Thaen", "แหลมแท่น", 13.302, 100.9],
      ],
    ],
  ),
  {
    ...trip(
      "nonthaburi",
      "/api/covers/ko-kret",
      ["Ko Kret by ferry", "นั่งเรือข้ามฟากเที่ยวเกาะเกร็ด"],
      [
        ["Wat Sanam Nuea ferry pier", "ท่าเรือวัดสนามเหนือ", 13.9128, 100.4917],
        [
          "Leaning pagoda at Wat Poramai Yikawat",
          "เจดีย์เอียง วัดปรมัยยิกาวาส",
          13.9127,
          100.49,
        ],
        [
          "Ko Kret pottery village",
          "หมู่บ้านเครื่องปั้นดินเผาเกาะเกร็ด",
          13.9129,
          100.486,
        ],
      ],
    ),
    description: [
      "Ride from Bangkok to Pak Kret and take the ferry across the Chao Phraya. Visit the leaning pagoda and explore the Mon pottery village on foot. Allow time for the ferry back and the drive to Bangkok within your charter.",
      "รับจากกรุงเทพฯ ไปปากเกร็ด นั่งเรือข้ามฟากแม่น้ำเจ้าพระยาที่ท่าวัดสนามเหนือ ชมเจดีย์เอียงและเดินเที่ยวชุมชนเครื่องปั้นดินเผาชาวมอญ เวลารถเหมารวมช่วงนั่งเรือไปกลับและส่งถึงกรุงเทพฯ",
    ],
    baseFare: 1200,
    discount: 0,
    durationMinutes: 420,
    departures: ["07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "10:30"],
  },
  {
    ...trip(
      "samut-prakan",
      "/api/covers/ancient-city",
      ["Ancient City (Muang Boran)", "เที่ยวเมืองโบราณ สมุทรปราการ"],
      [
        ["Ancient City entrance", "ทางเข้าเมืองโบราณ", 13.541, 100.6243],
        ["Sanphet Prasat Palace", "พระที่นั่งสรรเพชญปราสาท", 13.5457, 100.6287],
        ["Pavilion of the Enlightened", "ศาลาพระอรหันต์", 13.5488, 100.6254],
      ],
    ),
    description: [
      "Explore the architecture of Thailand in one day, from Sanphet Prasat Palace to the lakeside pavilion. The charter includes the drive back to Bangkok. Admission tickets are not included.",
      "ชมสถาปัตยกรรมไทยที่เมืองโบราณ ตั้งแต่พระที่นั่งสรรเพชญปราสาทถึงศาลากลางน้ำ เวลารถเหมารวมเดินทางกลับกรุงเทพฯ ราคาไม่รวมค่าบัตรเข้าชม",
    ],
    baseFare: 1200,
    discount: 0,
    durationMinutes: 420,
    departures: ["08:30", "09:00", "09:30", "10:00", "10:30"],
  },
];
export function today() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}
