export const trips = [
  {
    name: ["Ayutthaya Heritage Tour", "เที่ยวเมืองเก่าอยุธยา"],
    place: ["Ayutthaya", "อยุธยา"],
    image: "thailand",
    stops: [
      ["Wat Mahathat", "วัดมหาธาตุ"],
      ["Wat Phra Si Sanphet", "วัดพระศรีสรรเพชญ์"],
      ["Wat Chaiwatthanaram", "วัดไชยวัฒนาราม"],
    ],
  },
  {
    name: ["Bangkok & Chinatown", "กรุงเทพฯ และเยาวราช"],
    place: ["Bangkok", "กรุงเทพฯ"],
    image: "bangkok",
    stops: [
      ["Wat Pho", "วัดโพธิ์"],
      ["Wat Arun", "วัดอรุณ"],
      ["Chinatown", "เยาวราช"],
    ],
  },
  {
    name: ["Pattaya Coast Escape", "พักผ่อนริมทะเลพัทยา"],
    place: ["Chon Buri", "ชลบุรี"],
    image: "sea",
    stops: [
      ["Pattaya Beach", "หาดพัทยา"],
      ["Pratumnak viewpoint", "จุดชมวิวเขาพระตำหนัก"],
      ["Jomtien Beach", "หาดจอมเทียน"],
    ],
  },
];
export function today() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}
