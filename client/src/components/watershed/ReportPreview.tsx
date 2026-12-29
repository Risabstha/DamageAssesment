import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import type { Geometry, Results } from "../../types/watershed";
import { createBaseMap } from "../../utils/watershed/baseMap";
import type { BaseMap } from "../../utils/watershed/baseMap";
import Button from "../common/Button";
import ResultSummary from "./ResultSummary";
import MapAttribution from "../map/MapAttribution";

type Props = {
  geometry: Geometry;
  results: Results;
  name: string;
  baseMap: BaseMap;
  onClose: () => void;
  onPrint: () => void;
  printChecking: boolean;
  printError: string;
};

export function ReportMap({
  geometry,
  overlay,
  baseMap,
  onLoadingChange,
}: {
  geometry: Geometry;
  overlay: Results["lulc_overlay"];
  baseMap: BaseMap;
  onLoadingChange: (loading: boolean) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [tileError, setTileError] = useState(false);
  const [overlayError, setOverlayError] = useState(false);
  const [boundaryError, setBoundaryError] = useState(false);

  useEffect(() => {
    if (!element.current || !container.current) return;
    const mapElement = element.current;
    const mapContainer = container.current;
    let tilesLoading = true;
    let imageLoading = !!overlay && !("error" in overlay);
    let invalidBoundary = false;
    const updateLoading = () =>
      onLoadingChange(!invalidBoundary && (tilesLoading || imageLoading));
    const map = L.map(element.current, {
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      touchZoom: false,
      zoomSnap: 0,
      zoomAnimation: false,
      fadeAnimation: false,
    });
    const boundary = L.geoJSON(geometry, {
      interactive: false,
      style: { color: "#b83219", weight: 2, fillOpacity: 0 },
    }).addTo(map);
    map.createPane("report-land-cover").style.zIndex = "390";
    if (overlay && !("error" in overlay)) {
      const image = L.imageOverlay(overlay.image, overlay.bounds, {
        pane: "report-land-cover",
      });
      image.on("load", () => {
        imageLoading = false;
        updateLoading();
      });
      image.on("error", () => {
        imageLoading = false;
        setOverlayError(true);
        updateLoading();
      });
      image.addTo(map);
    }
    const tiles = createBaseMap(baseMap);
    tiles.on("loading", () => {
      tilesLoading = true;
      updateLoading();
    });
    tiles.on("load", () => {
      tilesLoading = false;
      updateLoading();
    });
    tiles.on("tileerror", () => setTileError(true));
    tiles.addTo(map);
    const fit = () => {
      const padding = Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      const bounds = boundary.getBounds();
      if (!bounds.isValid()) {
        invalidBoundary = true;
        setBoundaryError(true);
        updateLoading();
        return;
      }
      const northWest = map.project(bounds.getNorthWest(), 0);
      const southEast = map.project(bounds.getSouthEast(), 0);
      const ratio = (southEast.x - northWest.x) / (southEast.y - northWest.y);
      if (!Number.isFinite(ratio) || ratio <= 0) {
        invalidBoundary = true;
        setBoundaryError(true);
        updateLoading();
        return;
      }
      if (mapContainer.clientWidth <= 2 * padding) return;
      const maxHeight = (100 * 96) / 25.4;
      const width = Math.min(
        mapContainer.clientWidth,
        2 * padding + (maxHeight - 2 * padding) * ratio,
      );
      const height = 2 * padding + (width - 2 * padding) / ratio;
      mapElement.style.width = `${width}px`;
      mapElement.style.height = `${height}px`;
      map.invalidateSize({ animate: false });
      map.fitBounds(bounds, { padding: [padding, padding], animate: false });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(mapContainer);
    return () => {
      observer.disconnect();
      map.remove();
    };
  }, [geometry, overlay, baseMap, onLoadingChange]);

  return (
    <>
      {tileError && (
        <p role="alert" className="my-2 text-sm text-[#a33432]">
          Some map tiles could not be loaded. Check your connection before
          printing.
        </p>
      )}
      {overlayError && (
        <p role="alert" className="my-2 text-sm text-[#a33432]">
          The land-cover overlay could not be loaded.
        </p>
      )}
      {boundaryError && (
        <p role="alert" className="my-2 text-sm text-[#a33432]">
          The report boundary cannot be displayed on the map.
        </p>
      )}
      {!overlay && (
        <p className="my-2 text-sm text-[#60777d]">
          No land-cover overlay is available for this report.
        </p>
      )}
      <div ref={container} className="w-full">
        <div
          ref={element}
          aria-label="Report land-cover map"
          className="mx-auto overflow-hidden rounded-lg border border-[#dce5e8]"
        />
      </div>
      <p className="mt-1 text-center text-xs text-[#60777d]">
        <a href="https://leafletjs.com">Leaflet</a> |{" "}
        <MapAttribution baseMap={baseMap} />
      </p>
      <p className="mt-2 text-xs text-[#60777d]">
        Red outline: analysis boundary. Land-cover colors correspond to the
        legend below.
      </p>
    </>
  );
}

export default function ReportPreview({
  geometry,
  results,
  name,
  baseMap,
  onClose,
  onPrint,
  printChecking,
  printError,
}: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const [mapLoading, setMapLoading] = useState(true);

  useEffect(() => {
    dialog.current?.focus();
  }, []);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-preview-title"
      tabIndex={-1}
      onClick={(event) => {
        if (event.target instanceof Element && !event.target.closest("article, button, a")) {
          onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
        if (event.key !== "Tab") return;
        const focusable = event.currentTarget.querySelectorAll<HTMLElement>(
          "button:not(:disabled), a[href], [tabindex='0']",
        );
        if (!focusable.length) return;
        if (
          event.shiftKey &&
          (document.activeElement === focusable[0] ||
            document.activeElement === event.currentTarget)
        ) {
          event.preventDefault();
          focusable[focusable.length - 1].focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === focusable[focusable.length - 1]
        ) {
          event.preventDefault();
          focusable[0].focus();
        }
      }}
      className="fixed inset-0 z-[2000] overflow-y-auto bg-[#172e3b]/70 px-4 py-6 print:static print:overflow-visible print:bg-white print:p-0"
    >
      <div className="mx-auto max-w-[186mm]">
        <div className="mb-3 flex justify-end gap-2 print:hidden">
          <Button variant="secondary" size="small" onClick={onClose}>
            Close
          </Button>
          <Button
            size="small"
            disabled={mapLoading || printChecking}
            onClick={onPrint}
          >
            {printChecking ? "Checking..." : "Save PDF"}
          </Button>
        </div>
        {printError && (
          <p
            role="alert"
            className="mb-3 text-right text-sm text-white print:hidden"
          >
            {printError}
          </p>
        )}
        {mapLoading && (
          <p
            role="status"
            className="mb-3 text-right text-sm text-white print:hidden"
          >
            Loading report map…
          </p>
        )}
        <article className="bg-white px-6 py-7 text-[#172e3b] shadow-xl sm:px-10 print:px-10 print:py-7 print:shadow-none print:[print-color-adjust:exact]">
          <header className="border-b-2 border-[#12776f] pb-5">
            <p className="text-xs font-bold tracking-[.16em] text-[#12776f] uppercase">
              Antarikchya Disaster Protocol
            </p>
            <h1 id="report-preview-title" className="mt-2 text-2xl font-bold">
              Damage Assessment Report
            </h1>
            <p className="mt-2 text-sm text-[#60777d]">
              {name.trim() || "Untitled report"}
            </p>
          </header>
          <section className="mt-6 print:break-inside-avoid">
            <h2 className="mb-3 text-base font-bold tracking-[.07em] uppercase">
              Land-cover map
            </h2>
            <ReportMap
              geometry={geometry}
              overlay={results.lulc_overlay}
              baseMap={baseMap}
              onLoadingChange={setMapLoading}
            />
          </section>
          <ResultSummary
            results={results}
            user={null}
            reportId={null}
            busy={false}
            onSave={() => {}}
            onPreview={() => {}}
            onClick={() => {}}
            preview
          />
        </article>
      </div>
    </div>
  );
}
