import L from "leaflet";
import { getHydrologyStations } from "../../api/Station/HydrologyStationsApi";
import type {
  HydrologyStation,
  HydrologyStationsResponse,
} from "../../api/Station/HydrologyStationsApi";
import { errorMessage } from "../../api/Api";

export type StationLayerState = {
  enabled: boolean;
  message: string;
  error: boolean;
};

export type StationDetailsTarget = {
  station: HydrologyStation;
  stale: boolean;
  tooltip: HTMLDivElement;
};

type StationMarker = StationDetailsTarget & {
  marker: L.CircleMarker;
  overlay: L.Tooltip;
  closeButton: HTMLButtonElement;
};

export function createHydrologyStationLayer(
  map: L.Map,
  onState: (state: StationLayerState) => void,
  onDetailsChange: (details: StationDetailsTarget[]) => void,
) {
  const pane = map.createPane("hydrology-stations");
  pane.style.zIndex = "460";
  const tooltipPane = map.createPane("hydrology-station-tooltips");
  tooltipPane.style.zIndex = "710";
  const layer = L.layerGroup().addTo(map);
  const markers = new Map<number, StationMarker>();
  let pinned: StationMarker | null = null;
  let suppressFocusTooltip = false;
  let enabled = true;
  let disposed = false;
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastData = "";
  let message = "Loading hydrology stations…";
  let error = false;

  function notify() {
    if (!disposed) onState({ enabled, message, error });
  }

  function closePinned(restoreFocus = false) {
    if (!pinned) return;
    const entry = pinned;
    pinned = null;
    entry.closeButton.hidden = true;
    entry.overlay.close();
    entry.marker.getElement()?.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      const element = entry.marker.getElement();
      if (element instanceof HTMLElement || element instanceof SVGElement) {
        suppressFocusTooltip = true;
        element.focus();
        suppressFocusTooltip = false;
      }
    }
  }

  function openTooltip(entry: StationMarker, pin = false, focusClose = false) {
    if (pin) {
      if (pinned && pinned !== entry) closePinned();
      pinned = entry;
      entry.closeButton.hidden = false;
      entry.marker.getElement()?.setAttribute("aria-expanded", "true");
    }
    entry.overlay.setLatLng(entry.marker.getLatLng()).openOn(map);
    const container = entry.overlay.getElement();
    container?.setAttribute(
      "role",
      pin || pinned === entry ? "dialog" : "tooltip",
    );
    container?.setAttribute("aria-label", entry.station.station_name);
    if (pin && container) {
      const bounds = container.getBoundingClientRect();
      const mapBounds = map.getContainer().getBoundingClientRect();
      const padding = 8;
      const x =
        bounds.left < mapBounds.left + padding
          ? bounds.left - mapBounds.left - padding
          : Math.max(0, bounds.right - mapBounds.right + padding);
      const y =
        bounds.top < mapBounds.top + padding
          ? bounds.top - mapBounds.top - padding
          : Math.max(0, bounds.bottom - mapBounds.bottom + padding);
      if (x || y) map.panBy([x, y]);
    }
    if (focusClose) entry.closeButton.focus();
  }

  function handleEscape(event: KeyboardEvent) {
    if (event.key === "Escape" && pinned) {
      event.preventDefault();
      closePinned(true);
    }
  }
  map.getContainer().addEventListener("keydown", handleEscape);

  function render(data: HydrologyStationsResponse) {
    const serialized = JSON.stringify(data);
    if (serialized === lastData) return;
    lastData = serialized;
    const stationIds = new Set(data.stations.map((station) => station.id));
    for (const [id, entry] of markers) {
      if (!stationIds.has(id)) {
        layer.removeLayer(entry.marker);
        markers.delete(id);
      }
    }
    const details: StationDetailsTarget[] = [];
    for (const station of data.stations) {
      const stale = data.failed_station_ids.includes(station.id);
      const existing = markers.get(station.id);
      if (existing) {
        existing.station = station;
        existing.stale = stale;
        existing.marker.setLatLng([station.latitude, station.longitude]);
        existing.overlay.setLatLng(existing.marker.getLatLng());
        existing.marker
          .getElement()
          ?.setAttribute("aria-label", station.station_name);
        details.push(existing);
        continue;
      }
      const tooltip = document.createElement("div");
      const content = document.createElement("div");
      content.className = "hydrology-station-tooltip-content";
      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "hydrology-station-tooltip-close";
      closeButton.setAttribute("aria-label", "Close station details");
      closeButton.textContent = "\u00d7";
      closeButton.hidden = true;
      content.append(tooltip, closeButton);
      L.DomEvent.disableClickPropagation(content);
      const marker = L.circleMarker([station.latitude, station.longitude], {
        pane: "hydrology-stations",
        radius: 10,
        color: "#fff",
        weight: 2,
        fillColor: "purple",
        fillOpacity: 1,
        bubblingMouseEvents: false,
      });
      const tooltipOptions: L.TooltipOptions = {
        pane: "hydrology-station-tooltips",
        direction: "top",
        offset: [0, -10],
        className: "hydrology-station-tooltip",
        sticky: false,
        interactive: true,
        opacity: 1,
        permanent: true,
      };
      const overlay = L.tooltip(tooltipOptions, marker).setContent(content);
      const entry = { station, stale, tooltip, marker, overlay, closeButton };
      markers.set(station.id, entry);
      details.push(entry);
      closeButton.addEventListener("click", () => closePinned(true));
      marker.on("add", () => {
        const element = marker.getElement();
        element?.setAttribute("tabindex", "0");
        element?.setAttribute("role", "button");
        element?.setAttribute("aria-label", entry.station.station_name);
        element?.setAttribute("aria-haspopup", "dialog");
        element?.setAttribute("aria-expanded", "false");
        element?.addEventListener("keydown", (event) => {
          if (
            event instanceof KeyboardEvent &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            openTooltip(entry, true, true);
          }
        });
        element?.addEventListener("focus", () => {
          if (!suppressFocusTooltip) openTooltip(entry);
        });
        element?.addEventListener("blur", () => {
          if (pinned !== entry) overlay.close();
        });
      });
      marker.on("mouseover", () => openTooltip(entry));
      marker.on("mouseout", () => {
        if (pinned !== entry) overlay.close();
      });
      marker.on("click", () => openTooltip(entry, true));
      marker.on("remove", () => {
        if (pinned === entry) closePinned();
        else overlay.close();
      });
      marker.addTo(layer);
    }
    onDetailsChange(details);
  }

  async function refresh() {
    if (disposed || controller) return;

    if (timer !== null) clearTimeout(timer);
    timer = null;

    const request = new AbortController();
    controller = request;

    try {
      const data = await getHydrologyStations(request.signal);

      if (disposed || request.signal.aborted) return;

      render(data);

      const missing = data.stations.length < data.expected_station_count;

      error = data.failed_station_ids.length > 0 || missing;

      message = error
        // ? `Some station data is unavailable or stale (${data.stations.length}/${data.expected_station_count} available).`
        ? `Some station data is unavailable.`
        : "";
    } catch (failure: unknown) {
      if (disposed || request.signal.aborted) return;

      error = true;
      message = errorMessage(failure, "Could not load hydrology stations.");
    } finally {
      if (disposed || request.signal.aborted) return;

      controller = null;

      notify();

      timer = setTimeout(refresh, error ? 10_000 : 60_000);
    }
  }

  notify();
  refresh();

  return {
    setEnabled(value: boolean) {
      enabled = value;
      if (enabled) layer.addTo(map);
      else map.removeLayer(layer);
      notify();
    },
    retry: refresh,
    dispose() {
      disposed = true;
      controller?.abort();
      if (timer !== null) clearTimeout(timer);
      map.getContainer().removeEventListener("keydown", handleEscape);
      layer.remove();
      onDetailsChange([]);
    },
  };
}
