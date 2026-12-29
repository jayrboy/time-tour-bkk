import * as L from "leaflet";
import type { Point, Translate } from "./model";

export type MapItem = {
  id: string;
  point: Point;
  name: string;
};

type Group = { center: L.Point; items: MapItem[] };

// Recalculate in screen pixels so pins separate as the visitor zooms in.
function groupItems(map: L.Map, items: MapItem[]) {
  const groups: Group[] = [];
  for (const item of items) {
    const center = map.latLngToContainerPoint(item.point);
    const nearby = groups.find((g) => g.center.distanceTo(center) < 42);
    if (nearby) nearby.items.push(item);
    else groups.push({ center, items: [item] });
  }
  // Reserve space for individual place names before adding optional cluster labels.
  return groups.sort((a, b) => a.items.length - b.items.length);
}

function openGroup(map: L.Map, group: Group, select: (id: string) => void) {
  const bounds = L.latLngBounds(group.items.map((item) => item.point));
  if (
    !bounds.getNorthEast().equals(bounds.getSouthWest()) &&
    map.getZoom() < map.getMaxZoom()
  ) {
    map.fitBounds(bounds, { padding: [52, 52], animate: false });
    return;
  }
  // Tours can share an exact meeting place even at maximum zoom.
  const choices = document.createElement("div");
  choices.className = "tt-map-choices";
  for (const item of group.items) {
    const button = document.createElement("button");
    button.textContent = item.name;
    button.onclick = () => {
      map.closePopup();
      select(item.id);
    };
    choices.append(button);
  }
  L.popup().setLatLng(bounds.getCenter()).setContent(choices).openOn(map);
}

export function drawMarkers(
  map: L.Map,
  layer: L.LayerGroup,
  items: MapItem[],
  province: boolean,
  focus: string,
  select: (id: string) => void,
  t: Translate,
) {
  layer.clearLayers();
  const size = map.getSize();
  const groups = groupItems(map, items);
  const space = L.bounds([5, 5], [size.x - 5, size.y - 21]);
  const occupied = [
    L.bounds([0, 0], [52, 92]),
    L.bounds([size.x - 54, 0], [size.x, 54]),
    ...groups.map(({ center }) =>
      L.bounds(center.subtract([19, 19]), center.add([19, 19])),
    ),
  ];
  for (const group of groups) {
    const { center, items: members } = group;
    const first = members[0];
    const count = members.length;
    const active = members.some((item) => item.id === focus);
    const name =
      count === 1
        ? first.name
        : count +
          " " +
          (province ? t("stops", "จุดแวะ") : t("provinces", "จังหวัด"));
    const badge = document.createElement("span");
    badge.className = "tt-map-label";
    badge.textContent =
      count === 1 ? name : members.map((member) => member.name).join(" · ");
    const icon = L.divIcon({
      className:
        "tt-map-marker" +
        (active ? " is-selected" : "") +
        (count > 1 ? " is-group" : ""),
      html: badge,
      iconSize: [40, 40],
    });
    const activate = () =>
      count > 1 ? openGroup(map, group, select) : select(first.id);
    const marker = L.marker(first.point, {
      icon,
      title: badge.textContent,
      riseOnHover: true,
    })
      .on("click", activate)
      .on("keydown", ({ originalEvent }) => {
        if (originalEvent.key === "Enter" || originalEvent.key === " ") {
          L.DomEvent.stop(originalEvent);
          activate();
        }
      })
      .addTo(layer);
    const pin = marker.getElement()!;
    pin.setAttribute(
      "aria-label",
      count > 1 ? name + " · " + badge.textContent : name,
    );
    if (count > 1) pin.dataset.count = String(count);
    // Try either side of the pin, always leaving the other labels and controls clear.
    const width = badge.offsetWidth;
    const height = badge.offsetHeight;
    const left = Math.max(
      8,
      Math.min(center.x - width / 2, size.x - width - 8),
    );
    const positions = [
      [left, center.y - height - 22],
      [left, center.y + 22],
      [center.x + 22, center.y - height / 2],
      [center.x - width - 22, center.y - height / 2],
      [center.x - 10, center.y - height - 22],
      [center.x - width + 10, center.y - height - 22],
      [center.x - 10, center.y + 22],
      [center.x - width + 10, center.y + 22],
    ];
    badge.hidden = true;
    for (const [x, y] of positions) {
      const rect = L.bounds([x - 3, y - 3], [x + width + 3, y + height + 3]);
      if (!space.contains(rect) || occupied.some((box) => box.overlaps(rect)))
        continue;
      badge.style.left = x - center.x + 20 + "px";
      badge.style.top = y - center.y + 20 + "px";
      badge.hidden = false;
      occupied.push(rect);
      break;
    }
  }
}
