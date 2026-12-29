// Illustrated travel posters. Every drawing uses the same 800 × 456 landscape canvas.
const repeat = (count: number, draw: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => draw(i)).join("");
const at = (x: number, y: number, scale: number, shape: string) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${shape}</g>`;
const gradient = (id: string, from: string, to: string) =>
  `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#${from}"/><stop offset="1" stop-color="#${to}"/></linearGradient>`;

function sky(blue: string, horizon: string, x: number, y: number) {
  const cloud =
    '<path fill="#fff9e7" opacity=".72" d="M0 0q14-10 39-10q13-26 46-17q33-53 75 7q24-7 46 10l47 10Z"/>';
  return `${gradient("sky", blue, horizon)}
  <rect width="800" height="456" fill="url(#sky)"/>
  <g fill="#fff7ce"><circle cx="${x}" cy="${y}" r="84" opacity=".22"/><circle cx="${x}" cy="${y}" r="62"/></g>
  ${at(-35, 127, 0.94, cloud)}${at(115, 155, 0.51, cloud)}${at(581, 109, 1.29, cloud)}${at(462, 171, 0.7, cloud)}
  <path fill="none" stroke="#134962" stroke-width="3" d="M218 78q11-3 17 7q3-13 16-17m-50 31q7-4 13 3q2-9 9-11m28 7q9-4 15 4q3-9 10-12"/>`;
}
const hills = `<path fill="#36788a" opacity=".44" d="M0 143l119 72 179-72 165 67 105-26 101 29 131-67v204H0Z"/>
  <path fill="#1a666d" d="M0 176q100 22 148 86q28-4 109 12q59-30 171-28l105-33 46 11 95-48 126 57v117H0Z"/>`;
function river(y: number, near: string, far: string) {
  return `${gradient("water", far, near)}
  <rect y="${y}" width="800" height="${456 - y}" fill="url(#water)"/>
  <path fill="none" stroke="#fffcda" opacity=".56" stroke-width="2.5" stroke-linecap="round" d="${repeat(70, (i) => `M${(i * 149) % 800} ${y + 3 + ((i * 37) % (453 - y))}h${7 + ((i * 7) % 62)}`)}"/>`;
}

const fronds = repeat(
  6,
  (i) =>
    `<path transform="rotate(${i * 37 - 86})" fill="${i % 2 ? "#147066" : "#074b4c"}" d="M0 0Q10-137 132-97q-35 2-65 26l6-15-19 26 2-14-17 27 2-13Z"/>`,
);
const palm = `<path fill="#613f35" d="M0 7Q12 130-57 309h28Q28 128 9 0Z"/><path fill="#e7ae6e" d="M7 0q15 121-44 309h8Q28 128 9 0Z"/>${fronds}`;
const plants = `<path fill="#074644" d="M-20 0V-135L7-64Q-19-144 49-189l-9 32 16-17-34 134q25-80 117-93Q123-87 82-69l15-17-74 70q77-46 130-17L76 0Z"/><path fill="#449456" d="M0 0q52-46 76-126Q4-83 0 0M42 0q67-68 160-57Q132-12 42 0Z"/>`;
const edges = `${at(0, 456, 0.85, plants)}<g transform="translate(800 456) scale(-1.16 1.16)">${plants}</g>`;
const roof = `<path fill="#792a30" stroke="#ffbd5d" stroke-width="6" d="M-126 8q36-12 64-55L0-123l62 76q28 43 64 55Z"/>
 <path fill="#db5730" d="M-99 0l99-111L98 0Z"/>
 <path fill="#1c5b58" stroke="#ffd984" stroke-width="6" d="M-80 0L0-88 80 0Z"/>
 <path fill="#ffca66" d="M0-68l18 43L0-8l-18-17ZM-124 10l-17-37 31 27ZM124 10l17-37-31 27ZM0-100Q-14-130 5-154l4 44Z"/>`;
const arcades = repeat(11, (i) =>
  at(
    i * 49,
    0,
    1,
    '<path fill="#a64b31" d="M0 0v-35Q0-51 16-59q16 8 16 24V0Z"/><path fill="#143c48" d="M6 0v-34l10-17 10 17V0Z"/>',
  ),
);

function huaHin() {
  return `${sky("3287b0", "fff5c6", 591, 141)}${hills}
 <path fill="#ffd884" d="M0 260h800v105H0Z"/>
 <path fill="#ae352a" d="M0 270l86-90h612l102 90Z"/><path stroke="#fa9a49" stroke-width="8" d="M0 265h800M36 239h725"/>
 ${at(18, 351, 1, arcades)}${at(599, 351, 1, arcades)}
 <path fill="#fff0bb" d="M260 211h290v145H260Z"/><path fill="#a42c23" d="M199 257l84-126h243l94 126ZM235 338h342v23H235Z"/>
 <path fill="#562731" d="M234 248h343v20H234Z"/>
 ${repeat(5, (i) => at(267 + i * 65, 257, 1, '<path fill="#b43d2b" d="M-34 0H34Q6 2 6 35v52H-6V35Q-7 3-34 0"/><path stroke="#efa349" stroke-width="4" d="M0 0v78"/>'))}
 ${at(398, 231, 1.21, roof)}${at(183, 239, 0.66, roof)}${at(654, 239, 0.66, roof)}
 <path fill="#c46e4b" d="M0 354h800v102H0Z"/><path fill="#ffe3a4" d="M0 352h800v15H0Z"/>
 <path stroke="#572e2a" stroke-width="12" d="M0 396h800M0 434h800"/><path stroke="#ffd194" stroke-width="4" d="M0 390h800M0 428h800"/>
 <path fill="#9d292c" d="M0 271h216l46 57v47H0Z"/><path fill="#ffc860" d="M0 277h211l42 52H0Z"/>
 <path fill="#19404b" d="M0 281h205l29 39H0Z"/><path stroke="#ffce65" stroke-width="8" d="M40 278v47m64 0v-47m66 0v47"/>
 <path fill="#4a2c32" d="M0 361h247v16H0Z"/><path stroke="#f6a73b" stroke-width="5" d="M0 349h262"/>
 <circle fill="#fff8be" cx="244" cy="339" r="7"/><circle fill="#423033" cx="180" cy="378" r="14"/><circle fill="#423033" cx="52" cy="378" r="14"/>
 ${at(731, 181, 0.66, palm)}${edges}`;
}
function waterfall() {
  const fall = `<path fill="#224e4c" d="M-64 135l22-64 22-8L0 0h216l40 97 50 38Z"/>
 <path fill="url(#falls)" d="M0 0h193q5 52 32 128H-28Q4 72 0 0"/>
 <path stroke="#f4fff3" stroke-width="4" fill="none" opacity=".8" d="M17 0Q19 69-1 122M29 0Q28 63 16 108M100 0l-9 93M141 0l16 124M174 0q0 66 24 104"/>
 <ellipse fill="#d6fff1" cx="95" cy="125" rx="158" ry="15"/><path fill="#fffcea" d="M-41 124q17-28 68-17q17-19 47 11q47-21 76-10q38-17 92 16Z"/>`;
  return `${sky("5ebba9", "ffefaf", 376, 89)}${hills}
 ${gradient("falls", "fefff1", "61d0d3")}
 <path fill="#327955" d="M0 33Q180-4 329 180l169 2Q619-14 800 78v287H0Z"/>
 ${river(280, "077882", "6dd7b7")}
 <path fill="#21604e" d="M145 100l85-7 43 29 76 6 63 21 67-30 59-5 68-66v239H145Z"/>
 <path fill="#a5d46a" d="M203 100l85 11 54 23-66-5ZM443 132l57-27 49 4-44 23Z"/>
 ${at(328, 135, 0.81, fall)}${at(273, 244, 1.2, fall)}
 <path fill="#21574e" d="M127 411l60-66 34 6 42 60ZM491 429l59-42 81 42Z"/><path fill="#6ea355" d="M142 391l38-50 44 7 14 23-41-12ZM527 407l20-29 57 15-13 10Z"/>
 <path fill="#154942" d="M0 0h80l62 93 93 40L190 264l82 22-67 84L0 426ZM800 0h-54l-70 164-92 42 21 59-67 31 55 63 207 63Z"/>
 <path fill="#82ac48" d="M40 38l112 38 113 62-78 13-91-50ZM120 260l126-11 56 30-114 12ZM800 167l-97-4-127 43 39 19ZM650 267l-90 4-29 24 86 2Z"/>
 <path fill="#f9eea0" opacity=".16" d="M428 0L0 388l326-158L504 0ZM551 0 301 339 492 172 614 0Z"/>
 ${at(88, 236, 0.86, plants)}${at(620, 286, 1, plants)}${edges}`;
}
function market() {
  const house = `<path stroke="#453640" stroke-width="11" d="M-70-51v71M70-51v71M0-51v71"/>
 <path fill="#9b4d2c" d="M-87-101H87V-26H-87Z"/><path fill="#422b31" d="M-63-96H63v62H-63Z"/>
 <path fill="#e67137" stroke="#572535" stroke-width="5" d="M-110-104L0-186l110 82Z"/><path fill="#9d3832" d="M-81-107L0-168l81 61Z"/>
 ${repeat(9, (i) => `<path fill="${i % 2 ? "#fdcc63" : "#fff0c6"}" d="M${i * 22 - 99}-100h22l7 30q-11 14-22 0Z"/>`)}`;
  const boat = `<ellipse fill="#074645" cx="0" cy="5" rx="150" ry="10" opacity=".6"/>
 ${repeat(25, (i) => `<circle cx="${((i * 41) % 178) - 90}" cy="${-28 - ((i * 17) % 23)}" r="13" fill="${["#94ae39", "#ffa11c", "#f14539", "#ffe779"][i % 4]}"/>`)}
 <path fill="#5c2a29" stroke="#fba451" stroke-width="5" d="M-169-66Q-77-3 169-63L108-5Q0 12-115-10Z"/><path fill="#ea7836" d="M-127-34q96 28 262-10L92-25Q-52-4-127-34"/>`;
  return `${sky("4bb9b9", "ffdb8b", 323, 139)}${hills}${river(266, "096574", "e9b965")}
 ${at(117, 135, 0.6, palm)}${at(689, 147, 0.5, palm)}
 ${at(319, 269, 0.61, house)}${at(465, 275, 0.8, house)}${at(146, 289, 1.18, house)}${at(715, 310, 1.27, house)}
 ${at(431, 310, 0.55, boat)}${at(650, 383, 0.95, boat)}${at(243, 426, 1.4, boat)}
 <path stroke="#fadb8d" stroke-width="6" d="M225 354l10-128"/>
 <path fill="#e7442d" d="M99 266q141-155 273-1Z"/><path fill="#ffaf36" d="M101 266q78-70 139-69l-77 69ZM236 266l3-69 69 69Z"/>${edges}`;
}
function bridge() {
  const span = `<path fill="#263748" d="M-15 0h30l8 91h-46Z"/>
 <g stroke="#182d3b" fill="none"><path stroke-width="9" d="M0 0v-88Q35-130 120-130T240-88V0ZM0-66Q34-112 120-112T240-66"/>
 <path stroke-width="4" d="${repeat(6, (i) => `M${i * 40} 0l40-${i === 5 ? 66 : 94}V0l-40-${i === 0 ? 66 : 94}`)}"/></g>`;
  return `${sky("b36972", "ffe08f", 537, 143)}${hills}
 <path fill="#1b5659" d="M0 243l100-31 116 63 280 30 218-77 86-27v161H0Z"/>
 ${river(310, "1f5861", "ecac77")}
 <path fill="#ffdda4" d="M427 322h215l-160 12h115l-147 14 104 7-167 5 95-16h-44l110-17Z"/>
 <g opacity=".3" transform="translate(0 566) scale(1 -.52)">${repeat(4, (i) => at(i * 240 - 84, 296, 1, span))}</g>
 ${repeat(4, (i) => at(i * 240 - 84, 287, 1, span))}
 <path stroke="#162b37" stroke-width="16" d="M0 292H800"/><path stroke="#ffbf71" stroke-width="3" d="M0 284H800"/>
 <path fill="#072e39" d="M0 298l96 26 69 56L0 426ZM800 291l-83 42-11 25 94 10Z"/>${edges}`;
}
const spire = `<path fill="#db7b25" stroke="#ffe496" stroke-width="4" d="M0-155L27-13 44 0H-44l17-13Z"/>
${repeat(11, (i) => `<ellipse fill="#f9bf48" stroke="#ab5222" stroke-width="2" cx="0" cy="${-91 + i * 8}" rx="${11 + i * 2}" ry="4"/>`)}`;
function chedi() {
  return `${sky("126b98", "fce7b3", 602, 134)}${hills}
 <linearGradient id="gold"><stop stop-color="#9a4620"/><stop offset=".28" stop-color="#e3821d"/><stop offset=".68" stop-color="#ffbd2b"/><stop offset="1" stop-color="#fff3a8"/></linearGradient>
 ${at(386, 168, 0.97, spire)}
 <path fill="url(#gold)" stroke="#c86720" stroke-width="4" d="M350 151h72c46 27 93 45 99 128l33 31 30 20H188l30-20 33-31c6-83 53-101 99-128Z"/>
 <path fill="#ffe58b" d="M421 164q73 28 88 101q-24-55-88-101"/>
 ${repeat(6, (i) => `<rect fill="#c57115" stroke="#ffd44c" stroke-width="4" x="${240 - i * 15}" y="${264 + i * 11}" width="${292 + i * 30}" height="12" rx="6"/>`)}
 <path fill="#f7d79b" d="M0 324h800v132H0Z"/><path fill="#aa3523" d="M0 303h800v32H0Z"/>
 ${at(10, 402, 1, arcades)}${at(549, 402, 1, arcades)}
 <path fill="#fad997" d="M310 325h154v80H310Z"/><path fill="#3e2627" d="M350 405v-66l37-27 37 27v66Z"/>${at(387, 325, 0.68, roof)}
 ${repeat(5, (i) => `<path fill="#b7562a" d="M${310 - i * 18} ${405 + i * 11}h${154 + i * 36}l12 8H${298 - i * 18}Z"/>`)}
 ${at(62, 202, 0.83, palm)}${at(725, 256, 0.62, palm)}${edges}`;
}
function sothon() {
  const marbleRoof = `<path fill="#225a65" stroke="#fff2d3" stroke-width="6" d="M-133 0Q-56-21 0-138Q56-21 133 0Z"/>
 <path fill="#ffe7a3" stroke="#c27637" stroke-width="5" d="M-90 0L0-95 90 0Z"/><path fill="#964232" d="M-67 0L0-79 67 0Z"/>
 <path fill="#f7c35f" d="M-13-19L0-61 13-19 0-6ZM-141 5l-7-26 27 23ZM141 5l7-26-27 23Z"/>`;
  const hall = `<path fill="#f4eee1" d="M-125-13H125V75H-125Z"/><path fill="#9dcbcd" d="M-120 0H120V53H-120Z"/>
 ${repeat(5, (i) => at(i * 46 - 92, 13, 1, '<path fill="#a45a32" stroke="#fff6db" stroke-width="6" d="M-12 51V9L0-6 12 9v42Z"/>'))}
 ${at(0, -37, 0.84, marbleRoof)}${marbleRoof}`;
  return `${sky("578ec1", "ffd997", 164, 150)}${hills}${river(325, "0b6785", "b6d4cc")}
 <path fill="#c6e3dd" d="M0 249h800v82H0Z"/>
 ${at(114, 279, 0.65, hall)}${at(668, 279, 0.65, hall)}
 ${at(238, 268, 0.85, hall)}${at(538, 268, 0.85, hall)}
 ${at(390, 151, 0.87, spire)}
 <path fill="#fff3d1" stroke="#cf7536" stroke-width="4" d="M310 249v-83l80-69 80 69v83Z"/>
 ${at(390, 250, 1.08, hall)}
 <path fill="#c4793b" d="M0 325h800v13H0Z"/>
 <path fill="#ffe199" opacity=".62" d="M224 346h317l-153 15h111l-55 17h41l-96 14 36-10h-89l63-13-101-4 96-12Z"/>
 ${at(51, 181, 0.58, palm)}${at(741, 183, 0.54, palm)}${edges}`;
}
function airport() {
  const gate = `<path fill="#22546c" stroke="#efdfca" stroke-width="9" d="M0 0Q84-152 168 0Z"/>
 <path stroke="#82adb8" stroke-width="3" fill="none" d="M15 0Q84-120 153 0M43 0V-48M84 0V-73M125 0V-48M11-17H157M30-38H138"/>
 <path fill="#ffb45f" d="M10-9H159V-2H10Z"/>`;
  return `${sky("86578e", "ffcd72", 611, 222)}
 <path fill="#ffd696" opacity=".6" d="M0 210l405-43-251 43ZM800 162l-305 73 305-37Z"/>
 <path fill="#253754" d="M124 326l13-154h28l15 154Z"/>
 <path fill="#26364e" stroke="#ffd9b0" stroke-width="4" d="M126 199l-22-50h94l-25 50Z"/>
 <path stroke="#312b46" stroke-width="7" d="M95 151h111M151 150V49M126 152V94"/>
 <path fill="#e59365" d="M111 157h78l-6 12h-67Z"/>
 ${repeat(5, (i) => at(i * 168 - 38, 336, 1, gate))}
 <path fill="#263349" d="M0 336h800v120H0Z"/><path fill="#efa660" d="M0 344h800v5H0ZM0 401l707-38L0 425Z"/>
 <g transform="translate(476 150) rotate(-17)">
 <path fill="#47455f" d="M-45-8l-94-87h34L74-4Z"/>
 <path fill="#fbf2e0" d="M-210-27l-55-70h35l86 70H135q45 0 62 23q30 8 23 15q-10 12-80 12H-93q-134-12-153-40Z"/>
 <path fill="#d63f33" d="M-210-27l-55-70h35l86 70Z"/>
 <path fill="#294054" d="M146-19l28 4 16 13h-37Z"/>
 <path fill="#a5bac5" d="M-190 6h409q-2 17-79 17H-104Z"/>
 <path stroke-width="6" stroke="#34445f" stroke-dasharray="5 5" d="M-150-7H135"/>
 <path fill="#f8e1c9" stroke="#384867" stroke-width="3" d="M-22 5l-140 100h43L75 5Z"/>
 <path fill="#334568" d="M-15 36q-6 19 6 29h53V36Z"/><ellipse fill="#19283f" cx="44" cy="50" rx="7" ry="14"/></g>`;
}
function beach() {
  const umbrella = `<path stroke="#b56932" stroke-width="6" d="M0 0v90"/><path fill="#ee5837" d="M-100 0Q0-105 100 0Z"/><path fill="#fff0c0" d="M-56 0q49-103 112 0Z"/><path fill="#e94e34" d="M-15 0Q0-101 15 0Z"/>`;
  const sail =
    '<path fill="#fffdef" d="M0 0v-74L-43 0ZM6 0v-51L31 0Z"/><path fill="#bd4124" d="M-46 6h82l-12 9h-53Z"/>';
  return `${sky("219cd3", "d8faef", 300, 144)}
 <path fill="#20828b" d="M469 251q63-9 116-38t100-20l36-24 79-18v113H469Z"/>
 ${river(245, "4ae3c7", "0274a9")}
 <path fill="#ffffdc" d="M800 254Q145 278 421 325Q655 377 22 456H800Z"/>
 <path fill="#ffda8e" d="M800 260Q185 282 433 320T156 456H800Z"/>
 <path fill="#ddb87b" d="M424 433h122l18 11H413ZM647 386h70l-5 7h-91Z"/>
 ${at(240, 312, 0.84, sail)}${at(390, 273, 0.44, sail)}${at(590, 295, 0.44, umbrella)}${at(683, 329, 0.7, umbrella)}${at(494, 348, 1.03, umbrella)}
 ${at(90, 89, 1.3, palm)}${at(763, 108, 1.2, palm)}${edges}`;
}

const covers = new Map([
  ["hua-hin", huaHin],
  ["nakhon-nayok", waterfall],
  ["ratchaburi", market],
  ["kanchanaburi", bridge],
  ["nakhon-pathom", chedi],
  ["chachoengsao", sothon],
  ["suvarnabhumi", airport],
  ["bang-saen", beach],
]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const draw = covers.get((await params).slug);
  if (!draw) return new Response(null, { status: 404 });
  return new Response(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="456" viewBox="0 0 800 456">${draw()}</svg>`,
    {
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    },
  );
}
