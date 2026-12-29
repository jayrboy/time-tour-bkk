import { Button } from "@mui/material";
import {
  ArrowUpRight,
  CarFront,
  ChevronRight,
  MailCheck,
  MapPinned,
  QrCode,
  Route,
  Star,
  TicketCheck,
  UserRound,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useAdmin } from "./client";
import styles from "./Workflow.module.css";

type Step = {
  icon: LucideIcon;
  title: string;
  task: string;
  automatic: string;
  links: ({ area: string; label: string } | { href: string; label: string })[];
};

export default function Workflow({ go }: { go: (target: string) => void }) {
  const { lang, t } = useAdmin();
  const tasks = t("Your tasks", "สิ่งที่ผู้ดูแลทำ");
  const automatic = t("What the system does", "สิ่งที่ระบบทำอัตโนมัติ");
  const steps: Step[] = [
    {
      icon: MapPinned,
      title: t("Publish a tour", "เปิดขายทัวร์"),
      task: t(
        "Add provinces and pickup points. Set the daily hours, minimum days and fare for each tour, then publish.",
        "เพิ่มจังหวัดและจุดรับ กำหนดระยะเวลาต่อวัน จำนวนวันขั้นต่ำ และราคาของแต่ละทัวร์ แล้วกดเผยแพร่",
      ),
      automatic: t(
        "Open tours appear on the website. Daily hours include the ride back to the hotel.",
        "หน้าเว็บแสดงทัวร์ที่เปิดขาย เวลาต่อวันนับตั้งแต่รับจนถึงส่งกลับโรงแรม",
      ),
      links: [
        { area: "master-data", label: t("Master data", "ข้อมูลหลัก") },
        { area: "tours", label: t("Tour programmes", "โปรแกรมทัวร์") },
        { area: "pricing", label: t("Pricing", "ราคาและส่วนลด") },
      ],
    },
    {
      icon: QrCode,
      title: t("Share the QR guide", "ติดป้าย QR"),
      task: t(
        "Paste the tour page URL, download the PDF and test the code before placing it behind the driver’s seat.",
        "วางลิงก์หน้าทัวร์ ดาวน์โหลด PDF แล้วลองสแกนก่อนติดป้ายที่หลังเบาะคนขับ",
      ),
      automatic: t(
        "The PDF includes a QR code and instructions. Scanning opens the URL you entered.",
        "ระบบสร้างป้ายพร้อม QR และวิธีใช้งาน เมื่อสแกนแล้วจะเปิดลิงก์ที่ใส่ไว้",
      ),
      links: [{ area: "qr-codes", label: t("Create QR code", "สร้าง QR Code") }],
    },
    {
      icon: TicketCheck,
      title: t("Check the fare", "ตรวจราคาก่อนจอง"),
      task: t(
        "Passengers can book online. For assisted bookings, select “New booking” and agree on the trip and fare.",
        "ผู้โดยสารจองเองผ่านเว็บได้ หากจองให้ลูกค้า ให้เลือก “จองใหม่” แล้วทวนรายละเอียดและราคากับลูกค้า",
      ),
      automatic: t(
        "A quote checks availability without holding the car. Staff bookings use the regular fare. Card payments are off.",
        "ระบบเช็กรถว่างตอนเสนอราคา แต่ยังไม่กันรถ การจองโดยเจ้าหน้าที่ใช้ราคาปกติ และเว็บยังไม่รับชำระผ่านบัตร",
      ),
      links: [
        { area: "operations", label: t("Bookings & fleet", "การจองและรถ") },
      ],
    },
    {
      icon: CarFront,
      title: t("Manage the trip", "ดูแลการเดินทาง"),
      task: t(
        "Check the car schedule and booking notices. Review requests to reschedule or cancel before changing the booking.",
        "ตรวจตารางรถและการแจ้งเตือนการจอง พิจารณาคำขอเลื่อนวันหรือยกเลิกก่อนแก้ไขรายการ",
      ),
      automatic: t(
        "Confirmation reserves the car for each travel day. Pending requests leave the original booking in place.",
        "เมื่อยืนยันสำเร็จ ระบบกันรถทุกวันที่จอง ระหว่างรอพิจารณาคำขอ การจองเดิมยังมีผล",
      ),
      links: [
        { area: "notifications", label: t("Notifications", "แจ้งเตือน") },
        { area: "operations", label: t("Manage bookings", "จัดการการจอง") },
      ],
    },
    {
      icon: MailCheck,
      title: t("Keep guests informed", "แจ้งข่าวผู้โดยสาร"),
      task: t(
        "Choose the email mode and reminder time. Check the email log if a message is missing.",
        "เลือกโหมดส่งอีเมลและเวลาเตือนก่อนนัด หากลูกค้าไม่ได้รับข้อความ ให้ตรวจประวัติอีเมล",
      ),
      automatic: t(
        "Email requires Live mode. Reminders also need a scheduled email service. In-app notices work independently.",
        "อีเมลจะถึงลูกค้าในโหมดส่งจริงเท่านั้น อีเมลเตือนต้องให้ผู้พัฒนาตั้งเวลาส่ง ส่วนการแจ้งเตือนในเว็บทำงานแยกกัน",
      ),
      links: [
        { area: "email", label: t("Email settings", "ตั้งค่าอีเมล") },
        { area: "notifications/rules", label: t("Reminders", "เตือนวันเดินทาง") },
        {
          area: "notifications/deliveries",
          label: t("Email log", "ประวัติอีเมล"),
        },
      ],
    },
    {
      icon: Star,
      title: t("After the trip", "ติดตามหลังจบทริป"),
      task: t(
        "Read passenger reviews. In Customers, filter by booking date to see popular tours and repeat customers.",
        "อ่านรีวิวจากผู้โดยสาร แล้วเลือกช่วงวันที่จองในหน้าลูกค้าเพื่อดูทัวร์ยอดนิยมและลูกค้าที่กลับมาจองซ้ำ",
      ),
      automatic: t(
        "Guests can review each completed trip once. Two confirmed bookings under one email in the selected period count as a repeat customer.",
        "รีวิวได้ครั้งเดียวต่อทริปที่จบแล้ว ระบบนับลูกค้าซ้ำเมื่ออีเมลเดียวกันมีการจองที่ยืนยันแล้วอย่างน้อย 2 ครั้งในช่วงที่เลือก",
      ),
      links: [
        {
          href: lang ? "/th/reviews" : "/en/reviews",
          label: t("Public reviews", "รีวิวหน้าเว็บ"),
        },
        { area: "customers", label: t("Customers", "ลูกค้า") },
      ],
    },
  ];

  return (
    <div className={styles.flow}>
      <div className={styles.header} aria-hidden="true">
        <span>
          <Route size={17} />
          {t("Step", "ขั้นตอน")}
        </span>
        <span>
          <UserRound size={17} />
          {tasks}
        </span>
        <span>
          <Zap size={17} />
          {automatic}
        </span>
      </div>
      <ol className={styles.steps} role="list">
        {steps.map(
          ({ title, icon: Icon, task, automatic: result, links }, index) => (
            <li className={styles.step} key={index}>
              <h2 className={styles.title}>
                <span className={styles.marker}>
                  <Icon size={21} aria-hidden="true" />
                </span>
                <span>
                  <span className={styles.number}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {title}
                </span>
              </h2>
              <dl className={styles.details}>
                <div className={styles.task}>
                  <dt>
                    <UserRound size={15} aria-hidden="true" />
                    {tasks}
                  </dt>
                  <dd>
                    {task}
                    <div className={styles.links}>
                      {links.map((link) =>
                        "area" in link ? (
                          <Button
                            key={link.area}
                            size="small"
                            endIcon={<ChevronRight />}
                            onClick={() => go(link.area)}
                          >
                            {link.label}
                          </Button>
                        ) : (
                          <Button
                            key={link.href}
                            size="small"
                            href={link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={
                              link.label +
                              t(" (opens in a new tab)", " (เปิดในแท็บใหม่)")
                            }
                            endIcon={<ArrowUpRight />}
                          >
                            {link.label}
                          </Button>
                        ),
                      )}
                    </div>
                  </dd>
                </div>
                <div className={styles.result}>
                  <dt>
                    <Zap size={15} aria-hidden="true" />
                    {automatic}
                  </dt>
                  <dd>{result}</dd>
                </div>
              </dl>
            </li>
          ),
        )}
      </ol>
    </div>
  );
}
