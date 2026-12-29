import type { Translate } from "./client";

export function communicationLabels(t: Translate): Record<string, string> {
  return {
    TRIP_DAY: t("Trip-day reminder", "เตือนวันเดินทาง"),
    BOOKING_CONFIRMED: t("Booking confirmed", "ยืนยันการจอง"),
    BOOKING_CHANGED: t("Booking changed", "เปลี่ยนแปลงการจอง"),
    BOOKING_CANCELLED: t("Booking cancelled", "ยกเลิกการจอง"),
    NEWS_PUBLISHED: t("News published", "เผยแพร่ข่าวภายใน"),
    CHAT_WAITING: t("Chat waiting", "แชตรอรับเรื่อง"),
    CHAT_MESSAGE: t("New chat message", "ข้อความแชตใหม่"),
    EMAIL_FAILED: t("Email failed", "ส่งอีเมลไม่สำเร็จ"),
    STAFF_REPLIED: t("Staff replied", "เจ้าหน้าที่ตอบกลับ"),
    BOOKER: t("Booker", "ผู้จอง"),
    STAFF: t("Staff", "เจ้าหน้าที่"),
    ROOM_OWNER: t("Chat participant", "ผู้สนทนา"),
    IN_APP: t("In-app", "ในเว็บไซต์"),
    EMAIL: t("Email", "อีเมล"),
    "en-GB": t("English", "อังกฤษ"),
    "th-TH": "ไทย",

    SIMULATED: t("Simulated", "จำลองแล้ว"),
    ACCEPTED: t("Accepted", "ผู้ให้บริการรับแล้ว"),
    QUEUED: t("Queued", "รอส่ง"),
    SENDING: t("Sending", "กำลังส่ง"),
    RETRY: t("Retry pending", "รอลองใหม่"),
    CANCELLED: t("Cancelled", "ยกเลิกแล้ว"),
    OFF: t("Disabled", "ปิดส่ง"),
    SKIPPED: t("Skipped", "ข้าม"),
    FAILED: t("Failed", "ไม่สำเร็จ"),
    TIMEOUT: t("Timed out", "หมดเวลา"),
    QUOTA: t("Quota reached", "โควตาเต็ม"),
    BOUNCE: t("Bounced", "ตีกลับ"),
    BLOCKED: t("Blocked", "ถูกระงับ"),
  };
}
