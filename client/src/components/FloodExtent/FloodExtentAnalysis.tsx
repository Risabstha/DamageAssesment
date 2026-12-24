import { useId, useState, type SubmitEvent } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import type { BandRole, FloodIndex } from "../../api/FloodExtent/FloodExtent";
import Button from "../common/Button";

const inputClass =
  "w-full rounded-md border border-[#cbd5cc] bg-white px-3 py-2 text-sm text-[#183c40] transition-colors placeholder:text-[#60777b]/80 hover:border-[#12776f]/60 focus:border-[#12776f] focus:outline-none focus:ring-2 focus:ring-[#12776f]/20 disabled:cursor-not-allowed disabled:opacity-60";
const fileInputClass =
  "w-full cursor-pointer rounded-md border border-dashed border-[#cbd5cc] bg-white p-2 text-xs text-[#60777b] transition-colors file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-[#edf3f3] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#12776f] hover:border-[#12776f]/60 focus:border-[#12776f] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-[#cbd5cc]";
const labelClass = "flex flex-col gap-1.5 text-xs font-semibold text-[#183c40]";

export function AnalysisParameters({
  initialThreshold,
  initialMinPixels,
  disabled = false,
}: {
  initialThreshold: number;
  initialMinPixels: number;
  disabled?: boolean;
}) {
  const thresholdId = useId();
  const pixelsId = useId();
  const pixelsHintId = useId();
  const [threshold, setThreshold] = useState(String(initialThreshold));
  const [minPixels, setMinPixels] = useState(String(initialMinPixels));
  const thresholdNumber = Number(threshold);
  const pixelsNumber = Number(minPixels);
  const thresholdSlider = Number.isFinite(thresholdNumber)
    ? Math.max(-1, Math.min(1, thresholdNumber))
    : 0;
  const pixelsSlider = Number.isFinite(pixelsNumber)
    ? Math.max(0, Math.min(800, pixelsNumber))
    : 0;

  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-lg border border-[#dce5e8] p-3.5">
        <label
          htmlFor={thresholdId}
          className="flex items-center justify-between gap-2 text-xs font-semibold text-[#183c40]"
        >
          Threshold
          <span className="rounded-md bg-[#edf3f3] px-2 py-0.5 font-mono text-[11px] font-medium text-[#12776f]">
            {threshold === "" ? "—" : threshold}
          </span>
        </label>
        <input
          type="range"
          min="-1"
          max="1"
          step="any"
          value={thresholdSlider}
          onChange={(event) => {
            const value = event.target.value;
            setThreshold(value === "" ? "" : Number(value).toFixed(2));
          }}
          disabled={disabled}
          aria-label="Threshold slider"
          className="mt-2 w-full cursor-pointer accent-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <input
          id={thresholdId}
          className={inputClass}
          name="threshold"
          type="number"
          min="-1"
          max="1"
          step="any"
          value={threshold}
          onChange={(event) => setThreshold(event.target.value)}
          required
          disabled={disabled}
        />
        {/* <p className="text-xs leading-5 text-[#60777b]">
          Threshold ranges from -1 to 1.
        </p> */}
      </div>
      <div className="space-y-2 rounded-lg border border-[#dce5e8] p-3.5">
        <label
          htmlFor={pixelsId}
          className="flex items-center justify-between gap-2 text-xs font-semibold text-[#183c40]"
        >
          Minimum pixels
          <span className="rounded-md bg-[#edf3f3] px-2 py-0.5 font-mono text-[11px] font-medium text-[#12776f]">
            {minPixels === "" ? "—" : minPixels}
          </span>
        </label>
        <input
          type="range"
          min="0"
          max="800"
          step="1"
          value={pixelsSlider}
          onChange={(event) => setMinPixels(event.target.value)}
          disabled={disabled}
          aria-label="Minimum pixels slider"
          aria-describedby={pixelsHintId}
          className="mt-2 w-full cursor-pointer accent-[#12776f] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <input
          id={pixelsId}
          className={inputClass}
          name="minPixels"
          type="number"
          min="0"
          step="1"
          value={minPixels}
          onChange={(event) => setMinPixels(event.target.value)}
          required
          disabled={disabled}
          aria-describedby={pixelsHintId}
        />
        {/* <p id={pixelsHintId} className="text-xs leading-5 text-[#60777b]">
          The slider covers 0–800 pixels. Enter larger values in the number
          field. Minimum pixels removes small patches.
          {pixelsNumber > 800 && " The current value exceeds the slider range."}
        </p> */}
      </div>
    </div>
  );
}


type Props = {
  visible: boolean;
  signedIn: boolean;
  busy: boolean;
  index: FloodIndex;
  setIndex: (index: FloodIndex) => void;
  roles: BandRole[];
  mode: "stack" | "bands";
  setMode: (mode: "stack" | "bands") => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
};

export default function FloodExtentAnalysis({ visible, signedIn, busy, index, setIndex, roles, mode, setMode, onSubmit }: Props) {
  return (
      <form
        id="flood-analysis-section"
        hidden={!visible}
        aria-label="Flood analysis"
        onSubmit={(event) => void onSubmit(event)}
        className="space-y-5"
      >
        <fieldset disabled={!signedIn || busy} className="space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
                Report details
              </span>
              <span className="h-px flex-1 bg-[#e3ecee]" aria-hidden="true" />
            </div>
            <label className={labelClass}>
              Report name (optional)
              <input
                name="name"
                maxLength={48}
                className={inputClass}
                placeholder="e.g. Flood assessment"
              />
            </label>
            <label className={labelClass}>
              Spectral index
              <span className="relative block ">
                <select
                  className={`${inputClass} appearance-none pr-9 cursor-pointer`}
                  value={index}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (
                      value === "NDWI" ||
                      value === "MNDWI" ||
                      value === "NDVI" ||
                      value === "NDWI_GAO"
                    )
                      setIndex(value);
                  }}
                >
                  <option value="NDWI">NDWI (green / NIR)</option>
                  <option value="MNDWI">MNDWI (green / SWIR)</option>
                  <option value="NDVI">NDVI (red / NIR)</option>
                  <option value="NDWI_GAO">NDWI Gao (NIR / SWIR)</option>
                </select>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#60777b]"
                />
              </span>
            </label>
          </div>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
                Imagery
              </span>
              <span className="h-px flex-1 bg-[#e3ecee]" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#183c40]">
                Imagery format
              </span>
              <div
                role="group"
                aria-label="Imagery format"
                className="grid grid-cols-2 gap-1 rounded-lg bg-[#edf3f3] p-1 "
              >
                {(
                  [
                    { value: "stack", label: "Multiband TIFF" },
                    { value: "bands", label: "Separate band TIFFs" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={mode === option.value}
                    onClick={() => setMode(option.value)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === option.value
                        ? "bg-white text-[#12776f] shadow-sm"
                        : "text-[#60777b] enabled:hover:text-[#183c40]"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            {mode === "stack" ? (
              <>
                <label className={labelClass}>
                  Multiband TIFF
                  <input
                    className={fileInputClass}
                    name="stack"
                    type="file"
                    accept=".tif,.tiff"
                    required
                  />
                </label>
                <p className="text-xs leading-5 text-[#60777b]">
                  Enter 1-based band numbers for the selected index.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {roles.map((role, position) => (
                    <label key={role} className={labelClass}>
                      {role.toUpperCase()} band
                      <input
                        className={inputClass}
                        name={`band-${role}`}
                        type="number"
                        min="1"
                        step="1"
                        defaultValue={position + 1}
                        required
                      />
                    </label>
                  ))}
                </div>
              </>
            ) : (
              roles.map((role) => (
                <label key={role} className={labelClass}>
                  {role.toUpperCase()} TIFF
                  <input
                    className={fileInputClass}
                    name={role}
                    type="file"
                    accept=".tif,.tiff"
                    required
                  />
                </label>
              ))
            )}
            <label className={labelClass}>
              Area of interest GeoJSON (optional)
              <input
                className={fileInputClass}
                name="aoi"
                type="file"
                accept=".geojson,.json"
              />
              <span className="text-[11px] font-normal leading-4 text-[#60777b]">
                Must lie entirely inside the imagery.
              </span>
            </label>
          </div>
          <div className="space-y-4 border-t border-[#e3ecee] pt-4">
            <AnalysisParameters initialThreshold={0} initialMinPixels={20} />
            <div className="grid">
              <Button type="submit" disabled={busy || !signedIn}>
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2
                      size={16}
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    Working…
                  </span>
                ) : (
                  "Analyze flood extent"
                )}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>

  );
}
