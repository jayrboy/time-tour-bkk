import { useState } from "react";
import {
  Button,
  FormControlLabel,
  IconButton,
  Switch,
  Tab,
  Tabs,
  TextField,
} from "@mui/material";
import { ArrowDown, ArrowUp, Eye, MapPin, Plus, Trash2 } from "lucide-react";
import type { Values } from "../server/settings";
import type { MasterItem, Pickup } from "../master-data";
import { mapURL, money } from "../passenger/model";
import { AdminTable } from "./AdminTable";
import { useAdmin } from "./client";
import MasterExcel from "./MasterExcel";
import type { MasterGroup } from "./master-excel";
import styles from "./MasterData.module.css";

type Props = {
  values: Values;
  saved: Values;
  edit: (patch: Partial<Values>) => void;
  busy: boolean;
};
const isPickup = (item: MasterItem): item is Pickup => "point" in item;

export default function MasterData({ values, saved, edit, busy }: Props) {
  const { lang, t } = useAdmin();
  const [group, setGroup] = useState<MasterGroup>("provinces");
  const [selected, select] = useState("");
  const entries: MasterItem[] = values[group];
  const visible = entries.filter((row) => row.active);
  const item = entries.find((row) => row.id === selected) ?? entries[0];
  const index = entries.indexOf(item);
  const province = group === "provinces";
  const draft = !saved[group].some((row) => row.id === item.id);
  const linked = province
    ? values.tours.filter((tour) => tour.provinceId === item.id)
    : values.tours.filter(
        (tour) => item.id === "hotel" && tour.kind === "airport",
      );
  const selling = linked.filter((tour) => tour.active);
  const locked = item.active && (visible.length === 1 || selling.length > 0);
  const unnamed = t("New option", "ตัวเลือกใหม่");
  const amount = money(values.extraFare, lang);
  function update(items: MasterItem[]) {
    if (group === "provinces") edit({ provinces: items });
    else if (items.every(isPickup)) edit({ pickups: items });
  }
  function replace(next: MasterItem | Pickup) {
    update(entries.map((row) => (row.id === next.id ? next : row)));
  }
  function move(to: number) {
    const rows = entries.slice();
    [rows[index], rows[to]] = [rows[to], rows[index]];
    update(rows);
    select(item.id);
  }
  function add() {
    const option = { id: crypto.randomUUID(), name: ["", ""], active: true };
    if (province) edit({ provinces: [...values.provinces, option] });
    else
      edit({
        pickups: [
          ...values.pickups,
          { ...option, point: [NaN, NaN], bangkok: true, extra: false },
        ],
      });
    select(option.id);
  }
  const title = province ? t("Province", "จังหวัด") : t("Pickup point", "จุดรับ");
  const listTitle = province
    ? t("Provinces", "จังหวัด")
    : t("Pickup points", "จุดรับ");
  const columns = [
    title,
    province ? t("Open tours", "ทัวร์ที่เปิดขาย") : t("Pickup fee", "ค่ารับ"),
    t("Status", "สถานะ"),
  ];
  const preview = t("Live preview", "ตัวอย่างแบบสด");
  return (
    <fieldset className={styles.editor} disabled={busy}>
      <Tabs
        value={group}
        variant="fullWidth"
        aria-label={t("Option lists", "กลุ่มตัวเลือก")}
        onChange={(_, next: MasterGroup) => {
          setGroup(next);
          select("");
        }}
      >
        <Tab value="provinces" label={t("Provinces", "จังหวัด")} />
        <Tab value="pickups" label={t("Pickup points", "จุดรับ")} />
      </Tabs>
      <div className={styles.bar}>
        <strong>
          {t("Enabled", "เปิดใช้")} {visible.length} / {entries.length}
        </strong>
        <div className="actions">
          <MasterExcel
            key={group}
            group={group}
            values={values}
            apply={(items, id) => {
              update(items);
              select(id);
            }}
          />
          <Button
            onClick={add}
            variant="contained"
            startIcon={<Plus size={17} />}
            disabled={entries.length >= 100}
          >
            {province
              ? t("Add province", "เพิ่มจังหวัด")
              : t("Add pickup", "เพิ่มจุดรับ")}
          </Button>
        </div>
      </div>
      <AdminTable title={listTitle} columns={columns} className={styles.list}>
        {entries.map((row, i) => (
          <tr key={row.id} aria-current={item.id === row.id}>
            <th scope="row" data-label={columns[0]}>
              <button
                type="button"
                className="tt-select"
                onClick={() => select(row.id)}
                aria-pressed={item.id === row.id}
                aria-controls="master-fields"
              >
                <small>{i + 1}</small>
                <span>
                  <strong>{row.name[lang].trim() || unnamed}</strong>
                  <small className="tt-subline">
                    {row.name[1 - lang].trim() || "—"}
                  </small>
                </span>
              </button>
            </th>
            <td data-label={columns[1]}>
              {isPickup(row)
                ? row.extra
                  ? amount
                  : t("Free", "ฟรี")
                : values.tours.filter(
                    (tour) => tour.active && tour.provinceId === row.id,
                  ).length}
            </td>
            <td data-label={columns[2]}>
              <span
                className="tt-status"
                data-tone={row.active ? undefined : "warning"}
              >
                {row.active ? t("Enabled", "เปิดใช้") : t("Disabled", "ปิดใช้")}
              </span>
            </td>
          </tr>
        ))}
      </AdminTable>
      <div className={styles.layout}>
        <div className={styles.fields} id="master-fields">
          <div className={styles.bar}>
            <strong>
              {title} · {index + 1}
            </strong>
            <div>
              <IconButton
                aria-label={t("Move up", "เลื่อนขึ้น")}
                onClick={() => move(index - 1)}
                disabled={!index}
              >
                <ArrowUp size={18} />
              </IconButton>
              <IconButton
                aria-label={t("Move down", "เลื่อนลง")}
                onClick={() => move(index + 1)}
                disabled={index === entries.length - 1}
              >
                <ArrowDown size={18} />
              </IconButton>
            </div>
          </div>
          {item.name.map((name, i) => (
            <TextField
              size="small"
              key={i}
              required
              label={title + (i ? " · TH" : " · EN")}
              value={name}
              slotProps={{ htmlInput: { maxLength: 160 } }}
              onChange={(event) =>
                replace({
                  ...item,
                  name: item.name.map((text, k) =>
                    i === k ? event.target.value : text,
                  ),
                })
              }
            />
          ))}
          {isPickup(item) && (
            <>
              {item.id === "hotel" ? (
                <small>
                  {t(
                    "Guests enter their Bangkok hotel name and address when booking.",
                    "ผู้โดยสารระบุชื่อและที่อยู่โรงแรมในกรุงเทพฯ เมื่อจอง",
                  )}
                </small>
              ) : (
                <>
                  <div className={styles.coords}>
                    {item.point.map((coord, i) => (
                      <TextField
                        key={i}
                        size="small"
                        type="number"
                        required
                        label={
                          i ? t("Longitude", "ลองจิจูด") : t("Latitude", "ละติจูด")
                        }
                        value={Number.isFinite(coord) ? coord : ""}
                        slotProps={{
                          htmlInput: {
                            step: "any",
                            min: i ? -180 : -90,
                            max: i ? 180 : 90,
                          },
                        }}
                        onChange={(event) => {
                          const point: [number, number] = [...item.point];
                          point[i] =
                            event.target.value === ""
                              ? NaN
                              : Number(event.target.value);
                          replace({ ...item, point });
                        }}
                      />
                    ))}
                  </div>
                  {Math.abs(item.point[0]) <= 90 &&
                    Math.abs(item.point[1]) <= 180 && (
                      <a
                        className={styles.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        href={mapURL(item.point)}
                      >
                        <MapPin size={15} />
                        {t("Check on Google Maps", "ตรวจตำแหน่งบน Google Maps")}
                      </a>
                    )}
                  <FormControlLabel
                    control={
                      <Switch
                        checked={item.bangkok}
                        onChange={(_, bangkok) =>
                          replace({
                            ...item,
                            bangkok,
                            extra: bangkok ? false : item.extra,
                          })
                        }
                      />
                    }
                    label={t("Bangkok pickup (free)", "จุดรับในกรุงเทพฯ (ฟรี)")}
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        disabled={item.bangkok}
                        checked={!item.bangkok && item.extra}
                        onChange={(_, extra) => replace({ ...item, extra })}
                      />
                    }
                    label={t("Extra pickup fee", "คิดค่ารับพิเศษ") + " · " + amount}
                  />
                </>
              )}
            </>
          )}
          <FormControlLabel
            control={
              <Switch
                disabled={locked}
                checked={item.active}
                onChange={(_, active) => replace({ ...item, active })}
              />
            }
            label={t("Show in dropdown", "แสดงในรายการตัวเลือก")}
          />
          <small>
            {selling.length
              ? t(
                  "Close or update these linked tours first",
                  "ปิดขายหรือแก้ไขทัวร์ที่เชื่อมโยงต่อไปนี้ก่อน",
                ) +
                " · " +
                selling.map((tour) => tour.name[lang]).join(", ")
              : locked
                ? t(
                    "Keep at least one option enabled.",
                    "ต้องเปิดใช้งานอย่างน้อยหนึ่งตัวเลือก",
                  )
                : t(
                    "Turn off a published option to hide it. You can restore it later.",
                    "ปิดตัวเลือกที่เผยแพร่แล้วเพื่อซ่อนจากรายการ เปิดใช้ซ้ำได้ภายหลัง",
                  )}
          </small>
          {draft && (
            <Button
              startIcon={<Trash2 size={16} />}
              color="secondary"
              disabled={locked || !!linked.length}
              onClick={() => {
                update(entries.filter((row) => row.id !== item.id));
                select("");
              }}
            >
              {t("Remove new option", "ลบตัวเลือกใหม่")}
            </Button>
          )}
        </div>
        <section className={styles.preview} aria-label={preview}>
          <strong>
            <Eye size={17} />
            {preview}
          </strong>
          <div className={styles.coords}>
            {[0, 1].map((i) => (
              <label key={i}>
                <small>{i ? "ไทย" : "English"}</small>
                <select
                  lang={i ? "th" : "en"}
                  value={item.active ? item.id : (visible[0]?.id ?? "")}
                  onChange={(e) => select(e.target.value)}
                >
                  {visible.map((row) => (
                    <option key={row.id} value={row.id}>
                      {(row.name[i].trim() || unnamed) +
                        (isPickup(row) && row.extra
                          ? " +" + money(values.extraFare, i)
                          : "")}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <small>
            {province
              ? t(
                  "Active provinces are available when editing tours.",
                  "เมื่อแก้ไขทัวร์จะเลือกได้เฉพาะจังหวัดที่เปิดใช้",
                )
              : t(
                  "Travellers select a pickup point when booking.",
                  "ผู้โดยสารเลือกจุดรับได้ขณะจอง",
                )}
          </small>
        </section>
      </div>
    </fieldset>
  );
}
