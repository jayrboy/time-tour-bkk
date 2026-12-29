import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Map as LMap, Marker } from "leaflet";
import Image from "next/image";
import type { Pickup } from "../master-data";
import { Button, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { ExternalLink, List, Map as MapIcon } from "lucide-react";
import {
  itinerary,
  mapURL,
  rowTimes,
  tr,
  type Choice,
  type Quote,
  type Stop,
  type Tour,
} from "./model";
import "leaflet/dist/leaflet.css";
import { streetTiles } from "./street-map";

function RouteMap({
  stops,
  lang,
  selected,
  onSelect,
}: {
  stops: Stop[];
  lang: number;
  selected: number;
  onSelect: (index: number) => void;
}) {
  const t = tr(lang);
  const node = useRef<HTMLDivElement>(null);
  const state = useRef<{ map: LMap; markers: Marker[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const focusStop = useEffectEvent(() => {
    const view = state.current;
    if (!view) return;
    if (selected < 0) {
      view.map.closePopup();
      view.map.fitBounds(
        stops.map((s) => s.point),
        { padding: [35, 35], maxZoom: 14 },
      );
      return;
    }
    view.map.setView(stops[selected].point, 15, { animate: false });
    view.markers[selected].openPopup();
  });
  useEffect(() => {
    let visible = true;
    let resize: ResizeObserver | undefined;
    if (!node.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      import("leaflet")
        .then((L) => {
          if (!visible || !node.current) return;
          const map = L.map(node.current, {
            scrollWheelZoom: false,
            attributionControl: true,
          });
          streetTiles(L)
            .on("tileerror", () => {
              if (visible) setFailed(true);
            })
            .on("tileload", () => {
              if (visible) setFailed(false);
            })
            .addTo(map);
          L.polyline(
            stops.map((s) => s.point),
            { color: "#00685b", dashArray: "6 6", weight: 3 },
          ).addTo(map);
          const markers = stops.map((stop, i) => {
            const popup = document.createElement("div");
            const title = document.createElement("strong");
            title.textContent = i + 1 + ". " + stop.name;
            popup.append(title);
            if (stop.time)
              popup.append(document.createElement("br"), stop.time);
            if (stop.description)
              popup.append(document.createElement("br"), stop.description);
            const marker = L.marker(stop.point, {
              title: stop.name,
              keyboard: true,
              icon: L.divIcon({
                className: "tt-pin",
                html: String(i + 1),
                iconSize: [27, 27],
                iconAnchor: [
                  i === 0 ? 27 : i === stops.length - 1 ? 0 : 13,
                  23,
                ],
              }),
            })
              .addTo(map)
              .bindPopup(popup);
            marker.on("click", () => onSelect(i));
            return marker;
          });
          state.current = { map, markers };
          focusStop();
          resize = new ResizeObserver(() => map.invalidateSize());
          resize.observe(node.current);
        })
        .catch(() => {
          if (visible) setFailed(true);
        });
    });
    observer.observe(node.current);
    return () => {
      visible = false;
      observer.disconnect();
      resize?.disconnect();
      state.current?.map.remove();
      state.current = null;
    };
  }, [stops, onSelect]);
  useEffect(() => {
    focusStop();
  }, [selected, stops]);
  const focus = stops[Math.max(0, selected)];
  return (
    <div className="tt-map-col">
      <div
        ref={node}
        className="tt-route-map"
        aria-label={t("Trip route", "เส้นทางทัวร์")}
      />
      {failed && (
        <p role="status">
          {t(
            "Some map tiles could not load. Use the stops list or open the meeting point below.",
            "โหลดแผนที่บางส่วนไม่ได้ ดูรายการจุดแวะหรือเปิดแผนที่จุดนัดหมายด้านล่าง",
          )}
        </p>
      )}
      <small>
        {t("Approximate order of travel", "ลำดับการเดินทางโดยประมาณ")}
      </small>
      <div className="tt-row">
        <Button size="small" onClick={() => onSelect(-1)}>
          {t("Show full route", "ดูเส้นทางทั้งหมด")}
        </Button>
        <a
          className="tt-link"
          href={mapURL(focus.point)}
          target="_blank"
          rel="noreferrer"
        >
          {t("Open map", "เปิดแผนที่")} <ExternalLink size={14} />
        </a>
      </div>
      {selected >= 0 && (
        <p>
          <b>
            {selected + 1}. {focus.name}
            {focus.time && " · " + focus.time}
          </b>
          <br />
          {focus.description}
        </p>
      )}
    </div>
  );
}

export default function Itinerary({
  lang,
  choice,
  tour,
  pickupItem,
  quote,
}: {
  lang: number;
  choice: Choice;
  tour: Tour;
  pickupItem?: Pickup;
  quote: Quote | null;
}) {
  const t = tr(lang);
  const { extra, slot, planId, pickupId } = choice;
  const stops = useMemo(
    () =>
      itinerary(
        tour,
        { extra, slot, planId, pickupId },
        lang,
        pickupItem,
        quote ?? undefined,
      ),
    [tour, extra, slot, planId, pickupId, lang, pickupItem, quote],
  );
  const [selected, setSelected] = useState(-1);
  const [mode, setMode] = useState("list");
  if (!stops.length) return null;
  const { meetTime, returnTime } = rowTimes(slot, tour);
  return (
    <section className="tt-itinerary">
      <div className="tt-row">
        <h3>{t("Itinerary", "กำหนดการ")}</h3>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={mode}
          onChange={(_, value) => {
            if (value) setMode(value);
          }}
          className="tt-map-switch"
        >
          <ToggleButton value="list">
            <List size={16} />
            {t("List", "รายการ")}
          </ToggleButton>
          <ToggleButton value="map">
            <MapIcon size={16} />
            {t("Map", "แผนที่")}
          </ToggleButton>
        </ToggleButtonGroup>
      </div>
      {stops.some((s) => s.visitMinutes) && (
        <p className="tt-timetable-note">
          <strong>
            {meetTime}–{returnTime}
          </strong>{" "}
          {t(
            "Estimated schedule including pickup, lunch break and return. Times may vary with traffic.",
            "กำหนดการโดยประมาณ รวมเวลารับ พักกลางวัน และส่งกลับ เวลาอาจเปลี่ยนตามสภาพจราจร",
          )}
        </p>
      )}
      <div className={"tt-schedule tt-show-" + mode}>
        <ol>
          {stops.map((stop, i) => (
            <li key={i}>
              <button
                type="button"
                aria-pressed={selected === i}
                className="tt-plain"
                onClick={() => {
                  setSelected(i);
                  setMode("map");
                }}
              >
                <span>{i + 1}</span>
                <div>
                  {stop.time && <time>{stop.time}</time>}
                  <strong>{stop.name}</strong>
                  {stop.description && (
                    <p>
                      {stop.visitMinutes &&
                        `${stop.visitMinutes} ${t("min", "นาที")} · `}
                      {stop.description}
                    </p>
                  )}
                </div>
                {stop.image && (
                  <Image src={stop.image} alt="" width={58} height={68} />
                )}
              </button>
            </li>
          ))}
        </ol>
        <RouteMap
          stops={stops}
          lang={lang}
          selected={selected < stops.length ? selected : -1}
          onSelect={setSelected}
        />
      </div>
    </section>
  );
}
