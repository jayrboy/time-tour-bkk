import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Button, Dialog, IconButton } from "@mui/material";
import {
  ArrowLeft,
  ExternalLink,
  LocateFixed,
  MapPin,
  Maximize2,
  X,
} from "lucide-react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { mapURL, tr, type Tour } from "./model";
import { streetTiles } from "./street-map";
import { drawMarkers, type MapItem } from "./map-markers";
import "./tour-map.css";

type Area = { id: string; name: string; tours: Tour[] };

function MapCanvas({
  items,
  area,
  focus,
  choose,
  full,
  expand,
  lang,
  reset,
}: {
  items: MapItem[];
  area?: Area;
  focus?: MapItem;
  choose: (id: string) => void;
  full: boolean;
  expand: () => void;
  lang: number;
  reset: () => void;
}) {
  const t = tr(lang);
  const [failed, setFailed] = useState(false);
  const node = useRef<HTMLDivElement>(null);

  const state = useRef<{ map: L.Map; markers: L.LayerGroup } | null>(null);
  const selectMarker = useEffectEvent(choose);
  const onExpand = useEffectEvent(expand);
  const render = useEffectEvent(() => {
    if (!state.current) return;
    const { map, markers } = state.current;
    drawMarkers(
      map,
      markers,
      items,
      !!area,
      focus?.id ?? "",
      (id) => selectMarker(id),
      t,
    );
  });
  function fitAll(map: L.Map) {
    map.closePopup();
    map.fitBounds(
      items.map(({ point }) => point),
      {
        paddingTopLeft: [62, 64],
        paddingBottomRight: [40, 54],
        maxZoom: area ? 14 : 10,
        animate: false,
      },
    );
  }
  const fit = useEffectEvent(() => {
    const map = state.current?.map;
    if (!map) return;
    if (focus) {
      map.closePopup();
      map.setView(focus.point, 16, { animate: false });
    } else fitAll(map);
  });
  useEffect(() => {
    if (!node.current) return;
    const labels = tr(lang);
    const map = L.map(node.current, {
      zoomControl: false,
      trackResize: false,
      scrollWheelZoom: full,
      dragging: full || !L.Browser.mobile,
      doubleClickZoom: full,
      zoomSnap: 0.25,
      minZoom: 2,
      maxZoom: 18,
    });

    L.control
      .zoom({
        zoomInTitle: labels("Zoom in", "ซูมเข้า"),
        zoomOutTitle: labels("Zoom out", "ซูมออก"),
      })
      .addTo(map);
    const tiles = streetTiles(L);
    tiles
      .on("tileerror", () => setFailed(true))
      .on("tileload", () => setFailed(false))
      .addTo(map);
    if (!full) map.on("click", () => onExpand());
    if (area)
      for (const tour of area.tours) {
        if (tour.points.length > 1)
          L.polyline(tour.points, {
            color: "#00685b",
            dashArray: "5 7",
            weight: 3,
            interactive: false,
          }).addTo(map);
      }
    const markers = L.layerGroup().addTo(map);
    state.current = { map, markers };
    // The first moveend precedes Leaflet mounting the marker layer.
    map.whenReady(() => {
      map.on("moveend", () => render());
      render();
    });
    const resize = new ResizeObserver(() => {
      const size = map.getSize();
      if (
        size.x === node.current?.clientWidth &&
        size.y === node.current?.clientHeight
      )
        return;
      map.invalidateSize({ pan: false });
      fit();
    });
    resize.observe(node.current);
    return () => {
      resize.disconnect();
      tiles.off("tileerror").off("tileload");
      map.remove();
      state.current = null;
    };
  }, [area, full, lang]);

  useEffect(() => {
    fit();
  }, [items, focus, full]);
  return (
    <>
      <div className="tt-map-frame">
        <div
          className="tt-tour-map"
          ref={node}
          role="region"
          aria-label={t("Tour map", "แผนที่ทัวร์")}
        />
        <button
          className="tt-map-reset"
          onClick={() => {
            if (focus) reset();
            else if (state.current) fitAll(state.current.map);
          }}
          aria-label={t("Fit all markers", "แสดงหมุดทั้งหมด")}
          title={t("Fit all markers", "แสดงหมุดทั้งหมด")}
        >
          <LocateFixed size={20} />
        </button>
      </div>
      {failed && (
        <small role="status" className="tt-map-notice">
          {t(
            "Map unavailable. Select a name below.",
            "โหลดแผนที่ไม่สำเร็จ เลือกจากรายชื่อด้านล่างได้",
          )}
        </small>
      )}
    </>
  );
}

export default function TourMap({
  lang,
  places,
  destination,
  onChange,
}: {
  lang: number;
  places: Area[];
  destination: string;
  onChange: (id: string) => void;
}) {
  const t = tr(lang);
  const [full, setFull] = useState(false);
  const [selected, setSelected] = useState<MapItem>();
  const area = places.find((place) => place.id === destination);
  const items = useMemo<MapItem[]>(
    () =>
      area
        ? area.tours.flatMap((tour) =>
            tour.points.map((point, i) => ({
              id: tour.id + "-" + i,
              point,
              name: tour.stops[i][lang] || tour.stops[i][0],
            })),
          )
        : places.map(({ id, name, tours }) => ({
            id,
            name,
            point: tours[0].points[0],
          })),
    [area, lang, places],
  );
  const focus = selected && items.includes(selected) ? selected : undefined;
  const choose = (id: string) => {
    if (area && id) setSelected(items.find((item) => item.id === id));
    else {
      setSelected(undefined);
      onChange(id);
    }
  };
  const count =
    area?.tours.length ??
    places.reduce((sum, place) => sum + place.tours.length, 0);
  const heading = area?.name ?? t("Tour destinations", "จุดหมายทัวร์");
  const close = () => setFull(false);
  const panel = (
    <>
      <div className="tt-map-heading">
        {area && (
          <IconButton
            onClick={() => choose("")}
            aria-label={t("All provinces", "ทุกจังหวัด")}
          >
            <ArrowLeft size={20} />
          </IconButton>
        )}
        <h3>{heading}</h3>
        {full ? (
          <IconButton onClick={close} aria-label={t("Close map", "ปิดแผนที่")}>
            <X />
          </IconButton>
        ) : (
          <Button
            onClick={() => setFull(true)}
            startIcon={<Maximize2 size={16} />}
          >
            {t("Expand map", "ขยายแผนที่")}
          </Button>
        )}
      </div>
      <MapCanvas
        {...{ items, area, focus, full, lang, choose }}
        reset={() => setSelected(undefined)}
        expand={() => setFull(true)}
      />
      <div className="tt-map-details">
        <div className="tt-map-caption">
          <span>
            {area
              ? t("Tour stops", "จุดแวะตามโปรแกรม")
              : t("Tap a pin or select a province", "แตะหมุดหรือเลือกจังหวัด")}{" "}
            · {items.length}
          </span>
          {focus && (
            <a
              className="tt-link"
              href={mapURL(focus.point)}
              target="_blank"
              rel="noreferrer"
            >
              Google Maps <ExternalLink size={14} />
            </a>
          )}
        </div>
        <div className={area ? "tt-stops" : "tt-provinces"}>
          {items.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={focus?.id === item.id}
              onClick={() => choose(item.id)}
            >
              {area && <MapPin size={15} />}
              {item.name}
            </button>
          ))}
        </div>
      </div>
      {full && (
        <Button
          variant="contained"
          className="tt-map-results"
          onClick={() => {
            close();
            requestAnimationFrame(() =>
              document.querySelector("#tours .tt-cards")?.scrollIntoView(),
            );
          }}
        >
          {t(
            "View " + count + (count === 1 ? " tour" : " tours"),
            "ดู " + count + " ทัวร์",
          )}
        </Button>
      )}
    </>
  );
  return (
    <section className="tt-country" aria-label={heading}>
      {!full && panel}
      {full && (
        <Dialog
          open
          fullScreen
          aria-label={heading}
          onClose={close}
          slotProps={{ paper: { className: "tt tt-map-full" } }}
        >
          {panel}
        </Dialog>
      )}
    </section>
  );
}
