"use client";
import { useState } from "react";
import {
  TextField,
  Button,
  Checkbox,
  FormControlLabel,
  Alert,
  MenuItem,
  Stack,
  CircularProgress,
} from "@mui/material";
import { useAdmin, useResource, useSave } from "./client";
import { AdminTable } from "./AdminTable";
import { communicationLabels } from "./communication-labels";
import { asBangkokInput, fromBangkokInput, localTime } from "../platform";
import type { Values } from "../server/settings";
import { normalizeTour, tourValidation } from "../tour-catalog";
import { masterValidation } from "../master-data";
import { pickupPaymentPercent } from "../fares";
import ConfigPreview from "./ConfigPreview";
import MasterData from "./MasterData";
import TourEditor from "./TourEditor";

type Data = {
  active: { _id: number; values: Values; actor: string; createdAt: string };
  draft: { patch: Partial<Values>; reason: string } | null;
  templates: {
    event: string;
    audience: string;
    channel: string;
    locale: string;
  }[];
  preview: Record<string, Record<string, string | number>>;
};

function TemplateList({
  templates,
  values,
  selected,
  select,
}: {
  templates: Data["templates"];
  values: Values["templates"];
  selected: number;
  select: (index: number) => void;
}) {
  const { t } = useAdmin();
  const [search, setSearch] = useState("");
  const columns = [
    t("Event", "เหตุการณ์"),
    t("Recipient", "ผู้รับ"),
    t("Channel", "ช่องทาง"),
    t("Language", "ภาษา"),
    t("Status", "สถานะ"),
  ];
  const labels = communicationLabels(t);
  const rows = templates.map(({ event, audience, channel, locale }, index) => {
    const codes = [event, audience, channel, locale];
    const cells = codes.map((code) => labels[code] ?? code);
    return {
      index,
      event,
      cells,
      title: cells.join(" · "),
      keywords: [...codes, ...cells].join(" ").toLowerCase(),
    };
  });
  const terms = search.trim().toLowerCase().split(/\s+/);
  const matches = rows.filter((row) =>
    terms.every((term) => row.keywords.includes(term)),
  );
  return (
    <>
      <TextField
        type="search"
        size="small"
        label={t("Search templates", "ค้นหาแม่แบบ")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <AdminTable
        title={t("Message templates", "แม่แบบข้อความ")}
        className="tt-template-list"
        columns={columns}
        empty={
          matches.length
            ? undefined
            : t("No matching templates.", "ไม่พบแม่แบบที่ตรงกับคำค้น")
        }
      >
        {matches.map(({ index, cells, event, title }) => (
          <tr key={index} aria-current={selected === index}>
            <th scope="row" data-label={columns[0]}>
              <button
                type="button"
                className="tt-select"
                aria-label={title}
                aria-pressed={selected === index}
                aria-controls="template-fields"
                onClick={() => select(index)}
              >
                <small>{index + 1}</small>
                <span>
                  <strong>{cells[0]}</strong>
                  <small className="tt-subline">{event}</small>
                </span>
              </button>
            </th>
            <td data-label={columns[1]}>{cells[1]}</td>
            <td data-label={columns[2]}>{cells[2]}</td>
            <td data-label={columns[3]}>{cells[3]}</td>
            <td data-label={columns[4]}>
              <span
                className="tt-status"
                data-tone={values[index].enabled ? undefined : "neutral"}
              >
                {values[index].enabled
                  ? t("Enabled", "เปิดส่ง")
                  : t("Disabled", "ปิดส่ง")}
              </span>
            </td>
          </tr>
        ))}
      </AdminTable>
      <strong id="template-selection" role="status">
        {t("Editing", "กำลังแก้ไข")} {selected + 1} · {rows[selected].title}
      </strong>
    </>
  );
}

export default function SettingsPanel({ area }: { area: string }) {
  const { data, refresh } = useResource<Data>("config");
  return data ? (
    <Editor key={data.active._id} data={data} area={area} refresh={refresh} />
  ) : (
    <CircularProgress />
  );
}
function Editor({
  area,
  data,
  refresh,
}: {
  area: string;
  data: Data;
  refresh: () => Promise<void>;
}) {
  const { lang, t, session } = useAdmin();
  const { active, draft } = data;
  const [v, set] = useState<Values>(() => {
    const initial = { ...active.values, ...draft?.patch };
    if (initial.tours.some((item) => item.id == null))
      initial.tours = initial.tours.map(normalizeTour);
    return initial;
  });
  const [reason, setReason] = useState(draft?.reason || "");
  const [tour, setTour] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [index, select] = useState(0);
  const [confirm, confirmPublish] = useState(false);
  const { save, busy } = useSave(refresh);
  const changes = session.canEdit.filter(
    (k) =>
      JSON.stringify(v[k as keyof Values]) !==
      JSON.stringify(active.values[k as keyof Values]),
  );
  const patch = Object.fromEntries(
    changes.map((k) => [k, v[k as keyof Values]]),
  );
  const payload = {
    version: active._id,
    patch,
    reason,
    environment: session.environment,
  };
  function edit(values: Partial<Values>) {
    set({ ...v, ...values });
    confirmPublish(false);
  }
  const invalidTour = changes.includes("tours")
    ? v.tours.find((route) => tourValidation(route))
    : undefined;
  const masterError =
    v.provinces && v.pickups
      ? masterValidation(v.provinces, v.pickups, v.tours)
      : null;
  const invalidRate =
    changes.includes("usdRate") &&
    !(
      v.usdRate >= 1 &&
      v.usdRate <= 1000 &&
      Math.abs(v.usdRate * 100 - Math.round(v.usdRate * 100)) < 1e-7
    );
  const phones = ["contactPhone", "contactPhone2"] as const;
  const invalidPhone = (value?: string) =>
    !!value?.trim() &&
    (!/^\+?[\d ()-]{6,24}$/.test(value.trim()) ||
      !/^\d{6,15}$/.test(value.replace(/\D/g, "")));
  const invalidDeposit =
    changes.includes("depositPercent") &&
    (!Number.isInteger(v.depositPercent) ||
      v.depositPercent < 0 ||
      v.depositPercent > 100);
  const cannotSave =
    busy ||
    uploading ||
    !!masterError ||
    invalidRate ||
    phones.some((key) => invalidPhone(v[key])) ||
    invalidDeposit ||
    !!invalidTour ||
    !changes.length ||
    reason.trim().length < 2;
  const toggle = (
    key: "discountEnabled" | "ai" | "chat" | "qr" | "reminders" | "usdAuto",
    label: string,
  ) => (
    <FormControlLabel
      control={
        <Checkbox
          checked={!!v[key]}
          onChange={(e) => edit({ [key]: e.target.checked })}
        />
      }
      label={label}
    />
  );
  const number = (
    key:
      | "baseFare"
      | "extraFare"
      | "discount"
      | "quoteMinutes"
      | "leadMinutes"
      | "usdRate"
      | "depositPercent",
    label: string,
    min: number,
    max: number,
    step = 1,
  ) => (
    <TextField
      type="number"
      required
      label={label}
      value={Number.isFinite(v[key]) ? v[key] : ""}
      slotProps={{ htmlInput: { min, max, step } }}
      onChange={(e) =>
        edit({ [key]: e.target.value === "" ? NaN : Number(e.target.value) })
      }
    />
  );
  const temp = v.templates[index];
  const updateTemplate = (value: Partial<typeof temp>) =>
    edit({
      templates: v.templates.map((item, i) =>
        i === index ? { ...item, ...value } : item,
      ),
    });
  return (
    <>
      <div className="panel">
        <small>
          {session.environment} · v{active._id} · {active.actor}{" "}
          {active._id > 1 && localTime(active.createdAt, lang)}
        </small>
        {draft && (
          <Alert severity="info">
            {t("Your unpublished draft is loaded.", "แสดงร่างที่ยังไม่ได้เผยแพร่")}
          </Alert>
        )}
        {area === "pricing" && (
          <>
            <div className="row">
              {number(
                "baseFare",
                t("Private car (THB)", "ราคารถเหมา (บาท)"),
                0.01,
                1000000,
                0.01,
              )}
              {number(
                "extraFare",
                t("Extra pickup (THB)", "ค่ารับพิเศษ (บาท)"),
                0,
                1000000,
                0.01,
              )}
            </div>
            <small>
              {t(
                "Bangkok pickups are free. Expressway tolls, tollway charges and parking are excluded.",
                "รับในกรุงเทพฯ ฟรี ราคาไม่รวมค่าทางด่วน ค่าทางยกระดับโทลล์เวย์ และค่าจอดรถ",
              )}
            </small>
            <h3>{t("Online booking discount", "ส่วนลดจองผ่านเว็บ")}</h3>
            <small>
              {t(
                "Only out-of-town charters qualify. Bangkok and airport fares have no discount.",
                "ใช้เฉพาะรถเหมาออกต่างจังหวัด ราคากรุงเทพฯ และรับส่งสนามบินไม่มีส่วนลด",
              )}
            </small>
            <div className="row">
              {toggle("discountEnabled", t("Enabled", "เปิดใช้งาน"))}
              {number("discount", t("Discount (%)", "ส่วนลด (%)"), 0, 100, 0.01)}
            </div>
            <div className="row">
              {(["discountStart", "discountEnd"] as const).map((k, i) => (
                <TextField
                  key={k}
                  type="datetime-local"
                  slotProps={{ inputLabel: { shrink: true } }}
                  label={
                    (i ? t("End", "สิ้นสุด") : t("Start", "เริ่ม")) + " · UTC+7"
                  }
                  value={asBangkokInput(v[k])}
                  onChange={(e) =>
                    edit({ [k]: fromBangkokInput(e.target.value) })
                  }
                />
              ))}
            </div>
            <h3>{t("Currency and deposits", "สกุลเงินและเงินมัดจำ")}</h3>
            {toggle(
              "usdAuto",
              t(
                "Use the daily Frankfurter exchange rate",
                "ใช้อัตราแลกเปลี่ยนรายวันจาก Frankfurter",
              ),
            )}
            <div className="row">
              {number(
                "usdRate",
                t("THB per USD", "บาทต่อ 1 USD"),
                1,
                1000,
                0.01,
              )}
              {number(
                "depositPercent",
                t("Deposit (%)", "เงินมัดจำ (%)"),
                0,
                100,
              )}
            </div>
            <small>
              {v.usdAuto
                ? t(
                    "If a daily rate is unavailable, the website uses this rate.",
                    "หากดึงอัตรารายวันไม่ได้ ระบบจะใช้อัตราที่กำหนดนี้",
                  )
                : t(
                    "The website uses this rate to display USD prices.",
                    "เว็บไซต์ใช้อัตรานี้เพื่อแสดงราคาเป็น USD",
                  )}
            </small>
            <Alert severity="info">
              {t(
                `Card payments are off. Enter 0 to disable deposits. The deposit setting does not change the ${pickupPaymentPercent}% due at pickup on new bookings.`,
                `ยังไม่เปิดชำระผ่านบัตร ใส่ 0 เพื่อปิดมัดจำ การตั้งค่านี้ไม่เปลี่ยนยอดที่ลูกค้าต้องชำระเมื่อคนขับมารับ ซึ่งอยู่ที่ ${pickupPaymentPercent}% ของยอดสุทธิสำหรับการจองใหม่`,
              )}
            </Alert>
            {invalidRate && (
              <Alert severity="warning">
                {t(
                  "Use 1–1,000 THB per USD with at most two decimals.",
                  "กรอกอัตรา 1–1,000 บาทต่อ USD ทศนิยมไม่เกินสองตำแหน่ง",
                )}
              </Alert>
            )}
            {invalidDeposit && (
              <Alert severity="warning">
                {t(
                  "Enter a whole percentage from 0 to 100.",
                  "กรอกเปอร์เซ็นต์มัดจำเป็นจำนวนเต็มตั้งแต่ 0 ถึง 100",
                )}
              </Alert>
            )}
            <h3>{t("Public contact numbers", "เบอร์ติดต่อบนเว็บไซต์")}</h3>
            <div className="row">
              {phones.map((field, i) => (
                <TextField
                  key={field}
                  type="tel"
                  label={t("Contact phone ", "เบอร์ติดต่อ ") + (i + 1)}
                  value={v[field] ?? ""}
                  onChange={(e) => edit({ [field]: e.target.value })}
                  slotProps={{ htmlInput: { maxLength: 25 } }}
                  error={invalidPhone(v[field])}
                  helperText={
                    invalidPhone(v[field])
                      ? t("Check the phone number.", "กรุณาตรวจสอบเบอร์ติดต่อ")
                      : t("Leave blank to hide.", "เว้นว่างเพื่อซ่อน")
                  }
                />
              ))}
            </div>
          </>
        )}
        {area === "developer/settings" && (
          <>
            {toggle("chat", t("Passenger chat", "แชตผู้โดยสาร"))}
            {toggle("ai", t("Automatic replies", "ตอบกลับอัตโนมัติ"))}
            {toggle("qr", t("QR redirects (/q/)", "ลิงก์ป้าย QR เดิม (/q/)"))}
            {number(
              "quoteMinutes",
              t("Quote validity · 1–60 minutes", "อายุใบเสนอราคา 1–60 นาที"),
              1,
              60,
            )}
            <TextField
              select
              required
              label={t("Email simulation", "จำลองการส่งอีเมล")}
              value={v.simulation}
              onChange={(e) =>
                edit({ simulation: e.target.value as Values["simulation"] })
              }
            >
              {["OK", "TIMEOUT", "BOUNCE", "QUOTA", "TEMPORARY"].map((k) => (
                <MenuItem key={k} value={k}>
                  {k}
                </MenuItem>
              ))}
            </TextField>
          </>
        )}
        {area === "notifications/rules" && (
          <>
            {toggle("reminders", t("Trip-day reminders", "เตือนวันเดินทาง"))}
            {number(
              "leadMinutes",
              t("Minutes before meeting · 1–1440", "นาทีก่อนนัด 1–1440"),
              1,
              1440,
            )}
            <p>
              {t(
                "Applies to upcoming reminders. Earliest send time is midnight in Bangkok on the meeting date.",
                "ใช้กับงานเตือนที่ยังไม่ส่ง เริ่มส่งได้ตั้งแต่เที่ยงคืนวันนัดตามเวลาไทย",
              )}
            </p>
          </>
        )}
        {area === "master-data" && (
          <MasterData
            values={v}
            saved={active.values}
            edit={edit}
            busy={busy}
          />
        )}
        {area === "tours" && (
          <TourEditor
            values={v}
            selected={tour}
            select={setTour}
            change={(tours) => edit({ tours })}
            savedCount={active.values.tours.length}
            uploading={uploading}
            setUploading={setUploading}
            busy={busy}
          />
        )}
        {area === "notifications/templates" && (
          <>
            <TemplateList
              templates={data.templates}
              values={v.templates}
              selected={index}
              select={select}
            />
            <Stack
              id="template-fields"
              spacing={2}
              role="group"
              aria-labelledby="template-selection"
            >
              <FormControlLabel
                label={t("Enabled", "เปิดส่ง")}
                control={
                  <Checkbox
                    checked={temp.enabled}
                    onChange={(e) =>
                      updateTemplate({ enabled: e.target.checked })
                    }
                  />
                }
              />
              <TextField
                required
                label={t("Subject", "หัวข้อ")}
                value={temp.heading}
                slotProps={{ htmlInput: { maxLength: 160 } }}
                onChange={(e) => updateTemplate({ heading: e.target.value })}
              />
              <TextField
                required
                label={t("Message", "ข้อความ")}
                multiline
                rows={6}
                value={temp.body}
                slotProps={{ htmlInput: { maxLength: 3000 } }}
                onChange={(e) => updateTemplate({ body: e.target.value })}
              />
            </Stack>
          </>
        )}
        <ConfigPreview
          area={area}
          values={v}
          tour={tour}
          template={temp}
          meta={data.templates[index]}
          samples={data.preview}
        />
      </div>
      <div className="panel">
        {masterError && <Alert severity="warning">{masterError[lang]}</Alert>}
        {invalidTour && (
          <Alert severity="warning">
            {invalidTour.name[lang].trim() || t("New tour", "ทัวร์ใหม่")} ·{" "}
            {tourValidation(invalidTour)?.[lang]}
          </Alert>
        )}
        <TextField
          required
          label={t("Reason for change", "เหตุผลที่แก้ไข")}
          value={reason}
          slotProps={{ htmlInput: { minLength: 2, maxLength: 300 } }}
          onChange={(e) => {
            setReason(e.target.value);
            confirmPublish(false);
          }}
        />
        <small>{changes.join(" · ")}</small>
        {confirm && (
          <Alert severity="warning">
            {t(
              `Publish these changes to ${session.environment} now?`,
              `เผยแพร่การแก้ไขทั้งหมดไปยัง ${session.environment} ตอนนี้หรือไม่`,
            )}
          </Alert>
        )}
        <div className="actions">
          <Button
            disabled={cannotSave}
            variant="outlined"
            onClick={() => save("draft", payload)}
          >
            {t("Save draft", "บันทึกร่าง")}
          </Button>
          <Button
            variant="contained"
            disabled={cannotSave}
            onClick={() =>
              confirm ? save("publish", payload) : confirmPublish(true)
            }
          >
            {confirm
              ? t("Confirm publication", "ยืนยันเผยแพร่")
              : t("Publish", "เผยแพร่")}
          </Button>
        </div>
      </div>
    </>
  );
}
