import { useState } from "react";
import Image from "next/image";
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  IconButton,
  LinearProgress,
  TextField,
} from "@mui/material";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Check,
  ImagePlus,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";
import { duration, mapURL, money, photo } from "../passenger/model";
import type { Values } from "../server/settings";
import { photoBytes } from "../upload-limits";
import {
  newTour,
  requiredDays,
  maxTourDuration,
  tourSlots,
  tourTimes,
} from "../tour-catalog";
import { AdminTable } from "./AdminTable";
import { useAdmin } from "./client";
import styles from "./TourEditor.module.css";

type Tour = Values["tours"][number];
type Props = {
  values: Values;
  selected: number;
  select: (id: number) => void;
  change: (tours: Tour[]) => void;
  savedCount: number;
  uploading: boolean;
  setUploading: (value: boolean) => void;
  busy: boolean;
};
type Edit = (patch: Partial<Tour>) => void;

function swap<T>(items: T[], a: number, b: number) {
  const copy = items.slice();
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
}

function Pair({
  label,
  value,
  change,
  long = false,
  optional = false,
}: {
  label: string;
  value: string[];
  change: (pair: string[]) => void;
  long?: boolean;
  optional?: boolean;
}) {
  return (
    <div className={styles.fields}>
      {value.map((item, i) => (
        <TextField
          key={i}
          size="small"
          required={!optional}
          label={label + (i ? " · TH" : " · EN")}
          multiline={long}
          minRows={long ? 3 : undefined}
          slotProps={{ htmlInput: { maxLength: long ? 1500 : 160 } }}
          value={item}
          onChange={(e) =>
            change(value.map((s, k) => (k === i ? e.target.value : s)))
          }
        />
      ))}
    </div>
  );
}

function Photos({
  route,
  edit,
  uploading,
  setUploading,
}: Pick<Props, "uploading" | "setUploading"> & { route: Tour; edit: Edit }) {
  const { t, notify } = useAdmin();
  const [failure, setFailure] = useState<"file" | "limit" | "stats" | null>(
    null,
  );
  const messages = {
    file: t(
      "Upload failed. Check the photo type, size and connection, then retry.",
      "อัปโหลดไม่สำเร็จ ตรวจชนิดและขนาดไฟล์ รวมถึงการเชื่อมต่อ แล้วลองอีกครั้ง",
    ),
    limit: t(
      "This photo would exceed the storage budget. Check database and photo usage before uploading again.",
      "พื้นที่สำหรับภาพใหม่ไม่พอ โปรดตรวจสอบพื้นที่ฐานข้อมูลและพื้นที่เก็บภาพก่อนอัปโหลดอีกครั้ง",
    ),
    stats: t(
      "Uploads are paused because storage usage could not be checked. Refresh database status and try again.",
      "ระบบพักการอัปโหลดเพราะตรวจสอบพื้นที่ไม่ได้ โปรดรีเฟรชสถานะฐานข้อมูลแล้วลองอีกครั้ง",
    ),
  };
  const { gallery } = route;
  async function upload(file: File, cover: boolean) {
    setFailure(null);
    if (
      file.size > photoBytes ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ) {
      setFailure("file");
      return;
    }
    setUploading(true);
    const data = new FormData();
    data.set("file", file);
    try {
      const response = await fetch("/api/tour-images", {
        method: "POST",
        headers: { "X-TTB-Upload": "1" },
        body: data,
      });
      if (response.status === 401) return notify(Error("LOGIN"));
      if (response.status === 507) return setFailure("limit");
      if (response.status === 503) return setFailure("stats");
      if (!response.ok) throw Error();
      const { image } = await response.json();
      if (typeof image !== "string" || !image.startsWith("/api/tour-images/"))
        throw Error();
      if (cover) edit({ image });
      else edit({ gallery: [...gallery, image] });
    } catch {
      setFailure("file");
    } finally {
      setUploading(false);
    }
  }
  const add = (cover: boolean) => (
    <Button
      component="label"
      variant="outlined"
      size="small"
      startIcon={<ImagePlus size={17} />}
      disabled={uploading || (!cover && gallery.length >= 6)}
    >
      {cover ? t("Change cover", "เปลี่ยนภาพปก") : t("Add photo", "เพิ่มภาพ")}
      <input
        className={styles.file}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file, cover);
        }}
      />
    </Button>
  );
  return (
    <div className={styles.section}>
      <h3>{t("Cover and gallery", "ภาพปกและแกลเลอรี")}</h3>
      <div className={styles.photos}>
        <Image
          width={176}
          height={110}
          alt={t("Cover", "ภาพปก")}
          src={photo(route)}
          unoptimized
        />
        <div>
          <div className="actions">
            {add(true)} {add(false)}
          </div>
          <small>
            {gallery.length}/6 · JPEG, PNG, WebP ·{" "}
            {t(
              "Up to 3 MB per photo · Automatically compressed to WebP",
              "สูงสุด 3 MB ต่อภาพ · บีบอัดเป็น WebP อัตโนมัติ",
            )}
          </small>
        </div>
      </div>
      {uploading && (
        <LinearProgress aria-label={t("Uploading", "กำลังอัปโหลด")} />
      )}
      {failure && <Alert severity="error">{messages[failure]}</Alert>}
      {!!gallery.length && (
        <div className={styles.gallery}>
          {gallery.map((image, i) => {
            const cover = t("Use as cover", "ตั้งเป็นภาพปก") + " " + (i + 1);
            const remove = t("Remove photo", "นำภาพออก") + " " + (i + 1);
            return (
              <div key={i}>
                <Image
                  width={160}
                  height={100}
                  alt={t("Photo", "รูปที่") + " " + (i + 1)}
                  src={photo({ ...route, image })}
                  unoptimized
                />
                <IconButton
                  title={cover}
                  aria-label={cover}
                  onClick={() =>
                    edit({
                      image,
                      gallery: gallery.map((v, j) =>
                        j === i ? route.image : v,
                      ),
                    })
                  }
                >
                  <Check size={17} />
                </IconButton>
                <IconButton
                  title={remove}
                  aria-label={remove}
                  onClick={() =>
                    edit({ gallery: gallery.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 size={17} />
                </IconButton>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type RouteStops = Pick<Tour, "stops" | "points">;
function Stops({
  route: { stops, points },
  edit,
}: {
  route: RouteStops;
  edit: (patch: Partial<RouteStops>) => void;
}) {
  const { t } = useAdmin();
  return (
    <div className={styles.section}>
      <div className={styles.bar}>
        <h3>{t("Itinerary", "เส้นทางทัวร์")}</h3>
        <small>
          {stops.length}/12 {t("stops", "จุด")}
        </small>
      </div>
      {stops.map((names, i) => {
        const point = points[i];
        const name = t("Stop ", "จุดที่ ") + (i + 1);
        const move = (j: number) =>
          edit({ stops: swap(stops, i, j), points: swap(points, i, j) });
        return (
          <div className={styles.stop} key={i}>
            <div className={styles.bar}>
              <strong>{name}</strong>
              <div>
                <IconButton
                  aria-label={t("Move up", "เลื่อนขึ้น") + " " + name}
                  disabled={!i}
                  onClick={() => move(i - 1)}
                >
                  <ArrowUp size={17} />
                </IconButton>
                <IconButton
                  aria-label={t("Move down", "เลื่อนลง") + " " + name}
                  disabled={i === stops.length - 1}
                  onClick={() => move(i + 1)}
                >
                  <ArrowDown size={17} />
                </IconButton>
                <IconButton
                  aria-label={t("Remove", "นำออก") + " " + name}
                  disabled={stops.length === 1}
                  onClick={() =>
                    edit({
                      stops: stops.filter((_, j) => j !== i),
                      points: points.filter((_, j) => j !== i),
                    })
                  }
                >
                  <Trash2 size={17} />
                </IconButton>
              </div>
            </div>
            <Pair
              label={name}
              value={names}
              change={(pair) =>
                edit({ stops: stops.map((s, j) => (i === j ? pair : s)) })
              }
            />
            <div className={styles.fields}>
              {point.map((x, k) => (
                <TextField
                  key={k}
                  size="small"
                  type="number"
                  required
                  label={
                    (k ? t("Longitude", "ลองจิจูด") : t("Latitude", "ละติจูด")) +
                    " · " +
                    (i + 1)
                  }
                  value={Number.isFinite(x) ? x : ""}
                  slotProps={{
                    htmlInput: {
                      step: "any",
                      min: k ? -180 : -90,
                      max: k ? 180 : 90,
                    },
                  }}
                  onChange={(e) => {
                    const replacement: [number, number] = [...point];
                    replacement[k] =
                      e.target.value === "" ? NaN : Number(e.target.value);
                    edit({
                      points: points.map((p, j) => (j === i ? replacement : p)),
                    });
                  }}
                />
              ))}
            </div>
            {point.every(Number.isFinite) && (
              <a
                className={styles.pin}
                href={mapURL(point)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MapPin size={15} />
                {t("Check on Google Maps", "ตรวจตำแหน่งบน Google Maps")}
              </a>
            )}
          </div>
        );
      })}
      <Button
        variant="outlined"
        startIcon={<Plus size={17} />}
        disabled={stops.length >= 12}
        onClick={() =>
          edit({ stops: [...stops, ["", ""]], points: [...points, [NaN, NaN]] })
        }
      >
        {t("Add stop", "เพิ่มจุดแวะ")}
      </Button>
    </div>
  );
}

function Plans({ tour, edit }: { tour: Tour; edit: Edit }) {
  const { lang, t } = useAdmin();
  const [id, select] = useState("");
  const plans = tour.plans ?? [];
  const plan = plans.find((item) => item.id === id);
  const change = (patch: Partial<RouteStops & { name: string[] }>) =>
    edit({
      plans: plans.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    });
  function add() {
    const key = crypto.randomUUID();
    edit({
      plans: [
        ...plans,
        { id: key, name: ["", ""], stops: tour.stops, points: tour.points },
      ],
    });
    select(key);
  }
  return (
    <>
      <div className={styles.section}>
        <div className={styles.bar}>
          <h3>{t("Itinerary options", "แผนการเดินทาง")}</h3>
          <Button
            variant="outlined"
            startIcon={<Plus size={17} />}
            disabled={plans.length >= 4}
            onClick={add}
          >
            {t("Add plan", "เพิ่มแผน")}
          </Button>
        </div>
        <small>
          {t(
            "Each new plan starts with a copy of the main stops. Guests can select one plan per booking.",
            "แผนใหม่จะคัดลอกจุดแวะจากแผนหลัก ผู้โดยสารเลือกหนึ่งแผนต่อการจอง",
          )}
        </small>
        <TextField
          select
          size="small"
          id="edit-plan"
          label={t("Edit itinerary", "แก้ไขแผน")}
          value={id}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">{t("Main itinerary", "แผนหลัก")}</option>
          {plans.map((item, i) => (
            <option value={item.id} key={item.id}>
              {item.name[lang].trim() || t("Plan ", "แผนที่ ") + (i + 2)}
            </option>
          ))}
        </TextField>
        {plan && (
          <>
            <Pair
              label={t("Plan name", "ชื่อแผน")}
              value={plan.name}
              change={(name) => change({ name })}
            />
            <Button
              startIcon={<Trash2 size={16} />}
              color="secondary"
              onClick={() => {
                edit({ plans: plans.filter((item) => item.id !== id) });
                select("");
              }}
            >
              {t("Remove plan", "ลบแผนนี้")}
            </Button>
          </>
        )}
      </div>
      <Stops route={plan ?? tour} edit={plan ? change : edit} />
    </>
  );
}

export default function TourEditor({
  values,
  selected,
  select,
  change,
  savedCount,
  uploading,
  setUploading,
  busy,
}: Props) {
  const { t, lang } = useAdmin();
  const { tours, provinces } = values;
  const route = tours[selected];
  const province = provinces?.find((item) => item.id === route.provinceId);
  const kind = route.kind ?? "province";
  const airport = kind === "airport";
  const legacy = route.departures.length === 2;
  const maximum = maxTourDuration(route.departures);
  const validDuration =
    Number.isInteger(route.durationMinutes) &&
    route.durationMinutes >= 60 &&
    route.durationMinutes <= maximum;
  const floor = requiredDays(route);
  const edit: Edit = (patch) =>
    change(
      tours.map((tour, i) => (i === selected ? { ...tour, ...patch } : tour)),
    );
  function chooseService(next: Tour["kind"], region = province) {
    const location = regionalDefaults(next, region);
    const fare = { bangkok: 1500, airport: 700, province: null };
    const isDefault = route.baseFare == null || route.baseFare === fare[kind];
    const minimum = requiredDays({ provinceId: location?.id });
    edit({
      ...(location && { provinceId: location.id, place: location.name }),
      kind: next,
      baseFare: isDefault ? fare[next] : route.baseFare,
      discount: next === "province" ? route.discount : null,
      minDays: next === "airport" ? 1 : Math.max(minimum, route.minDays || 1),
      durationMinutes:
        legacy || airport === (next === "airport")
          ? route.durationMinutes
          : next === "airport"
            ? 120
            : 510,
    });
  }
  function regionalDefaults(next: Tour["kind"], region: typeof province) {
    if (next === "bangkok")
      return provinces?.find((p) => p.id === "bangkok" && p.active) ?? region;
    if (next === "airport" && kind !== "airport")
      return (
        provinces?.find((p) => p.id === "samut-prakan" && p.active) ?? region
      );
    return region;
  }
  const ordered = tours
    .filter((item) => item.archived === route.archived)
    .sort((a, b) => a.order - b.order || a.id - b.id);
  const position = ordered.indexOf(route);
  const move = (delta: number) => {
    // Change the presentation order only. The index belongs to existing bookings and QR links.
    const ids = swap(
      ordered.map((item) => item.id),
      position,
      position + delta,
    );
    change(
      tours.map((item) =>
        item.archived ? item : { ...item, order: ids.indexOf(item.id) },
      ),
    );
  };
  const add = () => {
    const id = tours.length;
    change([
      ...tours,
      {
        ...newTour(id),
        order: Math.min(
          99999,
          Math.max(...tours.map((item) => item.order)) + 1,
        ),
      },
    ]);
    select(id);
  };
  const status = (tour: Tour) =>
    tour.archived
      ? t("Archived", "ในคลัง")
      : tour.active
        ? t("Open", "เปิดขาย")
        : t("Closed", "ปิดขาย");
  const title = (tour: Tour) =>
    tour.name[lang].trim() ||
    tour.name[1 - lang].trim() ||
    t("New tour", "ทัวร์ใหม่");
  const other = tours.find((item) => item.archived !== route.archived);
  const canDiscard = selected === tours.length - 1 && selected >= savedCount;
  const listTitle = route.archived
    ? t("Archive", "คลังทัวร์")
    : t("Tour list", "รายการทัวร์");
  const columns = [
    t("Tour", "ทัวร์"),
    t("Province", "จังหวัด"),
    t("Base fare", "ราคาก่อนลด"),
    t("Duration", "ระยะเวลา"),
    t("Status", "สถานะ"),
  ];
  return (
    <fieldset
      className={styles.editor}
      disabled={busy || uploading}
      aria-busy={uploading}
    >
      <div className={styles.bar}>
        <h3>
          {listTitle} · {ordered.length}
        </h3>
        <div className="actions">
          {other && (
            <Button size="small" onClick={() => select(other.id)}>
              {route.archived
                ? t("Tour list", "รายการทัวร์")
                : t("Archive", "คลังทัวร์")}{" "}
              ({tours.length - ordered.length})
            </Button>
          )}
          <Button
            variant="contained"
            startIcon={<Plus size={18} />}
            disabled={tours.length >= 100}
            onClick={add}
          >
            {t("Add tour", "เพิ่มทัวร์")}
          </Button>
        </div>
      </div>
      <AdminTable title={listTitle} columns={columns} className={styles.list}>
        {ordered.map((item) => {
          const base = item.baseFare ?? values.baseFare;
          const location = provinces?.find((p) => p.id === item.provinceId);
          return (
            <tr key={item.id} aria-current={item === route}>
              <th scope="row" data-label={columns[0]}>
                <button
                  type="button"
                  className="tt-select"
                  aria-pressed={item === route}
                  onClick={() => select(item.id)}
                >
                  <Image
                    width={60}
                    height={42}
                    src={photo(item)}
                    unoptimized
                    alt=""
                  />
                  <span>
                    <strong>{title(item)}</strong>
                    {item.name[lang].trim() && (
                      <small className="tt-subline">
                        {item.name[1 - lang]}
                      </small>
                    )}
                  </span>
                </button>
              </th>
              <td data-label={columns[1]}>
                {location?.name[lang] || item.place[lang] || "—"}
              </td>
              <td data-label={columns[2]}>
                {Number.isFinite(base) ? money(base, lang) : "—"}
              </td>
              <td data-label={columns[3]}>
                {Number.isInteger(item.durationMinutes)
                  ? duration(item, lang)
                  : "—"}
              </td>
              <td data-label={columns[4]}>
                <span
                  className="tt-status"
                  data-tone={
                    item.archived
                      ? "neutral"
                      : item.active
                        ? undefined
                        : "warning"
                  }
                >
                  {status(item)}
                </span>
              </td>
            </tr>
          );
        })}
      </AdminTable>
      <div className={styles.bar}>
        {!route.archived && (
          <div>
            <IconButton
              aria-label={t("Move tour up", "เลื่อนทัวร์ขึ้น")}
              disabled={!position}
              onClick={() => move(-1)}
            >
              <ArrowUp size={18} />
            </IconButton>
            <IconButton
              aria-label={t("Move tour down", "เลื่อนทัวร์ลง")}
              disabled={position === ordered.length - 1}
              onClick={() => move(1)}
            >
              <ArrowDown size={18} />
            </IconButton>
            <small>
              {t("Display order", "ลำดับแสดงผล")} {position + 1}
            </small>
          </div>
        )}
        {canDiscard ? (
          <Button
            color="secondary"
            startIcon={<Trash2 size={17} />}
            onClick={() => {
              change(tours.slice(0, -1));
              select(selected - 1);
            }}
          >
            {t("Discard new tour", "ยกเลิกทัวร์ใหม่")}
          </Button>
        ) : (
          <Button
            startIcon={
              route.archived ? (
                <ArchiveRestore size={17} />
              ) : (
                <Archive size={17} />
              )
            }
            onClick={() => edit({ active: false, archived: !route.archived })}
          >
            {route.archived
              ? t("Restore as closed", "นำออกจากคลังและปิดขายไว้")
              : t("Archive tour", "เก็บเข้าคลัง")}
          </Button>
        )}
      </div>
      {route.archived ? (
        <Alert severity="info">
          {t(
            "Archived tours are hidden from travellers. Existing reservations are retained.",
            "ทัวร์ในคลังจะไม่แสดงบนหน้าเว็บ ประวัติการจองยังอยู่ครบ",
          )}
        </Alert>
      ) : (
        <>
          <div className={styles.section}>
            <div className={styles.bar}>
              <h3>{t("Tour details", "ข้อมูลทัวร์")}</h3>
              <FormControlLabel
                label={t("Published", "เปิดขาย")}
                control={
                  <Checkbox
                    checked={route.active}
                    onChange={(e) => edit({ active: e.target.checked })}
                  />
                }
              />
            </div>
            <Pair
              label={t("Title", "ชื่อทัวร์")}
              value={route.name}
              change={(name) => edit({ name })}
            />
            <TextField
              select
              required
              id="tour-kind"
              label={t("Service type", "ประเภทบริการ")}
              size="small"
              value={kind}
              slotProps={{ select: { native: true } }}
              onChange={(e) => chooseService(e.target.value as Tour["kind"])}
              helperText={
                route.plans?.length
                  ? t(
                      "Remove alternate plans before changing to an airport transfer.",
                      "ลบแผนสำรองก่อนเปลี่ยนเป็นบริการส่งสนามบิน",
                    )
                  : undefined
              }
            >
              <option value="province">
                {t("Out-of-town charter", "รถเหมาออกต่างจังหวัด")}
              </option>
              <option value="bangkok">
                {t("Bangkok charter", "รถเหมาในกรุงเทพฯ")}
              </option>
              <option disabled={!!route.plans?.length} value="airport">
                {t("Airport transfer (one way)", "ส่งสนามบิน (เที่ยวเดียว)")}
              </option>
            </TextField>
            {provinces?.length > 0 && (
              <TextField
                id="tour-province"
                select
                required
                size="small"
                slotProps={{
                  select: { native: true },
                  inputLabel: { shrink: true },
                }}
                label={t("Province", "จังหวัด")}
                value={province?.id ?? ""}
                helperText={t(
                  "Manage province options in Master data.",
                  "เพิ่มหรือแก้ไขจังหวัดที่เมนูข้อมูลหลัก",
                )}
                onChange={(event) => {
                  const item = provinces.find(
                    (p) => p.id === event.target.value,
                  );
                  if (item?.active) {
                    chooseService(
                      airport
                        ? "airport"
                        : item.id === "bangkok"
                          ? "bangkok"
                          : "province",
                      item,
                    );
                  }
                }}
              >
                <option value="" disabled>
                  {t("Choose a province", "เลือกจังหวัด")}
                </option>
                {provinces
                  .filter((p) => p.active || p.id === province?.id)
                  .map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.active}>
                      {p.name[lang]}
                      {!p.active && t(" (disabled)", " (ปิดใช้)")}
                    </option>
                  ))}
              </TextField>
            )}
            {(!provinces?.length ||
              (!route.provinceId && selected < savedCount)) && (
              <Pair
                label={t("Province", "จังหวัด")}
                value={route.place}
                change={(place) => edit({ place })}
              />
            )}
            <Pair
              label={t("Description (optional)", "รายละเอียด (ถ้ามี)")}
              long
              optional
              value={route.description}
              change={(description) => edit({ description })}
            />
          </div>
          <Photos
            key={`photos-${route.id}`}
            {...{ route, edit, uploading, setUploading }}
          />
          <div className={styles.section}>
            <h3>{t("Private car pricing", "ราคารถเหมา")}</h3>
            <small>
              {kind === "province" && province?.id !== "bangkok"
                ? t(
                    "Leave blank to follow global pricing. A custom discount applies year-round. Enter 0 to turn it off.",
                    "เว้นว่างเพื่อใช้ราคาหรือส่วนลดกลาง ส่วนลดที่ระบุเองมีผลตลอดเวลา ใส่ 0 เพื่อปิดส่วนลด",
                  )
                : t(
                    "No discount applies to Bangkok charters or airport transfers.",
                    "รถเหมาในกรุงเทพฯ และบริการส่งสนามบินไม่มีส่วนลด",
                  )}
            </small>
            <div className={styles.fields}>
              {(["baseFare", "discount"] as const)
                .filter(
                  (key) =>
                    key === "baseFare" ||
                    (kind === "province" && province?.id !== "bangkok"),
                )
                .map((key) => (
                  <TextField
                    key={key}
                    type="number"
                    size="small"
                    label={
                      key === "baseFare"
                        ? t("Tour fare (THB)", "ราคาทัวร์ (บาท)")
                        : t("Web discount (%)", "ส่วนลดเว็บ (%)")
                    }
                    placeholder={
                      key === "baseFare"
                        ? String(values.baseFare)
                        : t("Default", "ใช้ค่ากลาง")
                    }
                    slotProps={{
                      inputLabel: { shrink: true },
                      htmlInput: {
                        min: key === "baseFare" ? 0.01 : 0,
                        max: key === "baseFare" ? 1000000 : 100,
                        step: 0.01,
                      },
                    }}
                    value={route[key] ?? ""}
                    onChange={(e) =>
                      edit({
                        [key]:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                ))}
            </div>
          </div>
          <div className={styles.section}>
            <h3>{t("Daily schedule", "รอบเดินทาง")}</h3>
            <small>
              {airport
                ? t(
                    "One way from a Bangkok hotel to the airport. Duration reserves the car. Travel time depends on traffic.",
                    "รับจากโรงแรมในกรุงเทพฯ ไปสนามบินเที่ยวเดียว ระยะเวลาใช้กันคิวรถ เวลาเดินทางจริงขึ้นอยู่กับการจราจร",
                  )
                : legacy
                  ? t(
                      "Bangkok time. Duration includes the 30 minutes between meeting and departure.",
                      "เวลาไทย ระยะเวลารวมช่วงนัดพบก่อนรถออก 30 นาที",
                    )
                  : t(
                      "Daily duration runs from pickup to hotel drop-off, Bangkok time.",
                      "ระยะเวลาต่อวันนับตั้งแต่รับผู้โดยสารจนถึงส่งกลับโรงแรม ตามเวลาไทย",
                    )}
            </small>
            {!legacy && (
              <div className="row">
                {tourSlots(route).map((slot) => {
                  const { departureTime, returnTime } = tourTimes(slot, route);
                  return (
                    <b key={slot}>
                      {departureTime}
                      {!airport && validDuration && " – " + returnTime}
                    </b>
                  );
                })}
              </div>
            )}
            <div className={styles.fields}>
              {legacy &&
                route.departures.map((time, i) => (
                  <TextField
                    key={i}
                    required
                    label={t("Departure ", "รอบที่ ") + (i + 1)}
                    size="small"
                    type="time"
                    slotProps={{ inputLabel: { shrink: true } }}
                    value={time}
                    onChange={(e) =>
                      edit({
                        departures: route.departures.map((s, k) =>
                          k === i ? e.target.value : s,
                        ),
                      })
                    }
                  />
                ))}
              {!airport && (
                <TextField
                  type="number"
                  size="small"
                  required
                  label={t("Minimum days", "จำนวนวันขั้นต่ำ")}
                  value={Number.isFinite(route.minDays) ? route.minDays : ""}
                  slotProps={{ htmlInput: { min: floor, max: 7 } }}
                  helperText={
                    floor === 2
                      ? t(
                          "At least two days on this route.",
                          "เส้นทางนี้ต้องจองอย่างน้อยสองวัน",
                        )
                      : undefined
                  }
                  onChange={(e) =>
                    edit({
                      minDays:
                        e.target.value === "" ? NaN : Number(e.target.value),
                    })
                  }
                />
              )}
              <TextField
                type="number"
                size="small"
                required
                label={t("Duration (min)", "ระยะเวลา (นาที)")}
                slotProps={{ htmlInput: { min: 60, max: maximum, step: 1 } }}
                error={!validDuration}
                helperText={
                  maximum < 60
                    ? t(
                        "Choose an earlier last departure.",
                        "เลือกรอบสุดท้ายให้เร็วขึ้น",
                      )
                    : !validDuration
                      ? t(
                          `Enter 60–${maximum} whole minutes to finish by 23:44.`,
                          `กรอกจำนวนเต็ม 60–${maximum} นาที เพื่อจบทริปภายใน 23:44 น.`,
                        )
                      : airport
                        ? t("Vehicle reservation time", "เวลาที่กันคิวรถ")
                        : duration(route, lang) + t(" per day", " ต่อวัน")
                }
                value={
                  Number.isFinite(route.durationMinutes)
                    ? route.durationMinutes
                    : ""
                }
                onChange={(e) =>
                  edit({ durationMinutes: Number(e.target.value || NaN) })
                }
              />
              <TextField
                type="number"
                size="small"
                required
                label={t("Passengers (1–4)", "ผู้โดยสารสูงสุด (1–4)")}
                slotProps={{ htmlInput: { min: 1, max: 4 } }}
                value={
                  Number.isFinite(route.maxPassengers)
                    ? route.maxPassengers
                    : ""
                }
                onChange={(e) =>
                  edit({ maxPassengers: Number(e.target.value || NaN) })
                }
              />
            </div>
          </div>
          {airport ? (
            <Stops route={route} edit={edit} />
          ) : (
            <Plans key={`plans-${route.id}`} tour={route} edit={edit} />
          )}
        </>
      )}
    </fieldset>
  );
}
