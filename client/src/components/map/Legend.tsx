import { useId, useState } from "react";
import type { RiverLayerState } from "../../utils/watershed/riverStreamLayer";
import type { StationLayerState } from "../stations/hydrologyStationLayer";
import Button from "../common/Button";
import {
  AlertCircle,
  Droplets,
  ExternalLink,
  Layers,
  LoaderCircle,
  Map,
  MapPin,
  Satellite,
} from "lucide-react";
import Tooltip from "@mui/material/Tooltip";

type AnalysisLayer = {
  enabled: boolean;
  message: string;
  error: boolean;
  onChange: (enabled: boolean) => void;
};

type Props = {
  baseMap: "osm" | "satellite";
  onBaseMapChange: (baseMap: "osm" | "satellite") => void;
  baseMapError: boolean;
  state: RiverLayerState;
  onChange: (enabled: boolean) => void;
  onRetry: () => void;
  stations: StationLayerState;
  onStationsChange: (enabled: boolean) => void;
  onStationsRetry: () => void;
  analysisLayers: { buildings: AnalysisLayer; wards: AnalysisLayer } | null;
  analysisLayersLoading: boolean;
};

function AnalysisLayerToggle({
  label,
  swatch,
  layer,
}: {
  label: string;
  swatch: string;
  layer: AnalysisLayer;
}) {
  return (
    <>
      <label
        className="
              flex cursor-pointer items-center gap-2
              rounded-md p-1.5 transition hover:bg-slate-100
            "
      >
        <input
          type="checkbox"
          checked={layer.enabled}
          onChange={(event) => layer.onChange(event.target.checked)}
          className="h-3.5 w-3.5 shrink-0 accent-[#13776f]"
        />
        <span className={swatch} />
        <span className="text-xs font-medium text-slate-700">{label}</span>
      </label>
      {layer.message && (
        <span
          role={layer.error ? "alert" : "status"}
          className={`text-[.72rem] ${layer.error ? "text-[#a33432]" : "text-[#60777d]"}`}
        >
          {layer.message}
        </span>
      )}
    </>
  );
}

export default function Legend({
  baseMap,
  onBaseMapChange,
  baseMapError,
  state,
  onChange,
  onRetry,
  stations,
  onStationsChange,
  onStationsRetry,
  analysisLayers,
  analysisLayersLoading,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  return (
    <div
      className={`
    absolute left-2 sm:left-2.5
    top-36 sm:top-40 md:top-44 lg:top-51.5
    z-[1000]

    ${expanded ? "w-[200px] p-2" : "w-[35px]"}

    max-h-[55vh] sm:max-h-[50vh] lg:max-h-[75vh]
    compact:left-auto
    compact:right-3
    compact:top-16
    compact:max-h-[calc(max(45vh,240px)-5rem)]
    overflow-hidden

    rounded-sm border-2 border-black/30
    bg-white/95 shadow-[0_8px_30px_rgba(15,23,42,0.14)]
    backdrop-blur-md

    transition-[width,padding] duration-300 ease-in-out
    motion-reduce:transition-none
    print:hidden

  `}
      aria-label="Map layers"
    >
      {/* Header */}
      <Tooltip
        title={expanded ? "Collapse Legend" : "Expand Map Legend"}
        arrow
        placement="right"
        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
      >
        <button
          type="button"
          aria-label={expanded ? "Collapse Legend" : "Expand Legend"}
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded((value) => !value)}
          className={`
            cursor-pointer
      flex h-8 w-8 shrink-0 items-center justify-center
      rounded-md text-gray-800
      transition-colors hover:bg-[#103c47]/10
      focus-visible:outline-2 focus-visible:outline-offset-2
      focus-visible:outline-sky-600
      motion-reduce:transition-none
      ${expanded ? "bg-gray-100" : ""}
    `}
        >
          <Layers size={17} aria-hidden="true" />
        </button>
      </Tooltip>

      {/* Animated content */}
      <div
        id={contentId}
        aria-hidden={!expanded}
        inert={!expanded}
        className={`
      grid
      transition-[grid-template-rows,opacity]
      duration-300 ease-in-out
      motion-reduce:transition-none
      ${expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}
    `}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            className="
        mt-2 flex max-h-[calc(55vh-48px)]
        flex-col gap-3 overflow-y-auto overscroll-contain
        pr-0.5
        sm:max-h-[calc(65vh-48px)]
        lg:max-h-[calc(75vh-48px)]
        compact:max-h-[calc(max(45vh,240px)-8rem)]
      "
          >
            {/* Base map */}
            <div className="space-y-1 border-b border-slate-200 pb-3">
              <p className="text-[10px] font-semibold uppercase pl-1 tracking-wider text-[#183c40]">
                Base map
              </p>

              <div className="grid grid-cols-2  gap-1.5 sm:gap-2">
                <label
                  className={`
                    flex cursor-pointer justify-between items-center gap-2 rounded-lg border p-2
                transition-colors
                ${
                  baseMap === "osm"
                    ? "border-[#13776f]/40 bg-[#13776f]/10 text-[#183c40]"
                    : "border-slate-200 text-[#183c40] hover:bg-slate-50"
                }
              `}
                >
                  <input
                    type="radio"
                    name="base-map"
                    checked={baseMap === "osm"}
                    onChange={() => onBaseMapChange("osm")}
                    className="h-3 w-3 shrink-0 accent-[#13776f]"
                  />

                  <div className="min-w-0 m-auto text-center">
                    <Map size={15} className="mx-auto" />
                    <span className="mt-1 block text-[10px] font-medium">
                      Streets
                    </span>
                  </div>
                </label>

                <label
                  className={`
                flex cursor-pointer justify-between items-center
                gap-1 rounded-lg border p-2
                transition-colors
                ${
                  baseMap === "satellite"
                    ? "border-[#13776f]/40 bg-[#13776f]/10 text-[#183c40]"
                    : "border-slate-200 text-[#183c40] hover:bg-slate-50"
                }
              `}
                >
                  <input
                    type="radio"
                    name="base-map"
                    checked={baseMap === "satellite"}
                    onChange={() => onBaseMapChange("satellite")}
                    className="h-3 w-3 shrink-0 accent-[#13776f]"
                  />

                  <div className="min-w-0 m-auto text-center">
                    <Satellite size={15} className="mx-auto" />
                    <span className="mt-1 block text-[10px] font-medium">
                      Satellite
                    </span>
                  </div>
                </label>
              </div>

              {baseMapError && (
                <p role="alert" className="text-[10px] text-red-600">
                  Some map tiles could not be loaded. Check your connection.
                </p>
              )}
            </div>

            {/* Overlay layers */}
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#183c40]">
                Overlay layers
              </p>

              {/* River streams */}
              <div>
                <label
                  className="
              flex cursor-pointer items-center gap-2
              rounded-md p-1.5 transition hover:bg-slate-100
            "
                >
                  <input
                    type="checkbox"
                    checked={state.enabled}
                    onChange={(event) => onChange(event.target.checked)}
                    className="h-3.5 w-3.5 shrink-0 accent-[#13776f]"
                  />

                  <span className="w-5 shrink-0 border-t-[3px] border-[#1384c4]" />

                  <span className="text-xs font-medium text-slate-700">
                    River streams
                  </span>
                </label>

                {state.message && (
                  <p
                    role={state.error ? "alert" : "status"}
                    className={`px-2 text-[10px] ${
                      state.error ? "text-red-600" : "text-slate-500"
                    }`}
                  >
                    {state.message}
                  </p>
                )}

                {state.error && (
                  <div className="px-2 pt-1">
                    <Button variant="secondary" size="small" onClick={onRetry}>
                      Retry
                    </Button>
                  </div>
                )}

                {/* Hydrology stations */}

                <label
                  className="
              flex cursor-pointer items-center gap-2
              rounded-md p-1.5 transition hover:bg-slate-100
            "
                >
                  <input
                    type="checkbox"
                    checked={stations.enabled}
                    onChange={(event) => onStationsChange(event.target.checked)}
                    className="h-3.5 w-3.5 shrink-0 accent-[#13776f]"
                  />

                  <span
                    className="
                mx-1 h-3 w-3 shrink-0 rounded-full
                border-2 border-white bg-[#742aa5]
                shadow-[0_0_0_1px_#742aa5]
              "
                  />

                  <span className="text-xs font-medium text-slate-700">
                    Hydrology stations
                  </span>
                </label>

                {stations.message && (
                  <p
                    role={stations.error ? "alert" : "status"}
                    className={`px-2 text-[10px] ${
                      stations.error ? "text-red-600" : "text-slate-500"
                    }`}
                  >
                    {stations.message}
                  </p>
                )}

                {stations.error && (
                  <div className="px-2 pt-1">
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={onStationsRetry}
                    >
                      Retry stations
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Analysis layers */}
            {analysisLayersLoading && (
              <div className="flex items-center gap-2 px-2 text-[10px] text-slate-500">
                <LoaderCircle size={13} className="animate-spin" />
                Loading analysis layers...
              </div>
            )}

            {analysisLayers && (
              <div className="space-y-2 border-t border-slate-200 pt-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#183c40]">
                  Analysis layers
                </p>
                <div>
                  <AnalysisLayerToggle
                    label="Building footprints"
                    swatch="h-3 w-3 mx-1 shrink-0 border border-[#a61e4d] bg-yellow-300"
                    layer={analysisLayers.buildings}
                  />

                  <AnalysisLayerToggle
                    label="Ward boundaries"
                    swatch="w-5 shrink-0 border-t-2 border-dashed border-[#343a40]"
                    layer={analysisLayers.wards}
                  />
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="border-t border-slate-200 pt-2">
              <a
                href="https://www.openstreetmap.org/fixthemap"
                target="_blank"
                rel="noopener noreferrer"
                className="
              flex items-center gap-1.5
              text-[10px] font-medium text-[#183c40]
              hover:text-[#13776f]
            "
              >
                <ExternalLink size={12} />
                Report a map issue
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
