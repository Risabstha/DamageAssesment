import { useId, useState } from "react";
import type { CombinedRiverBuffer } from "../../api/watershed/RiverStreamsApi";
import type { RiverFeature } from "../../utils/watershed/riverStreamLayer";
import Button from "../common/Button";
import InputField from "../common/InputField";
import {
  AlertCircle,
  CheckCircle2,
  CircleX,
  Info,
  LoaderCircle,
  Waves,
  X,
} from "lucide-react";
import { useMenu } from "../../stores/menuContext";

const MIN_BUFFER_METERS = 10;
const MAX_BUFFER_METERS = 1000;

type Props = {
  streams: RiverFeature[];
  distance: number;
  buffer: CombinedRiverBuffer | null;
  loading: boolean;
  error: string;
  onDistanceChange: (distance: number) => void;
  onUseBoundary: () => void;
  onRetry: () => void;
  onRemoveStream: (id: number) => void;
  onClose: () => void;
};

function formatDistance(meters: number) {
  return meters >= 1000
    ? `${(meters / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} km`
    : `${meters} m`;
}

export default function RiverStreamPanel({
  streams,
  distance,
  buffer,
  loading,
  error,
  onDistanceChange,
  onUseBoundary,
  onRetry,
  onRemoveStream,
  onClose,
}: Props) {
  const {
    menuOpen,
    setMenuOpen,
    toggleMenu,
    dmgAssessmentOpen,
    setDmgAssessmentOpen,
    toggleDmgAssessment,
  } = useMenu();

  const sliderId = useId();
  const [distanceInput, setDistanceInput] = useState<string | null>(null);
  const inputValue = Number(distanceInput);
  const invalidDistance =
    distanceInput !== null &&
    (distanceInput.trim() === "" ||
      !Number.isInteger(inputValue) ||
      inputValue < MIN_BUFFER_METERS ||
      inputValue > MAX_BUFFER_METERS);
  return (
    <section
      className="
    absolute bottom-3 left-3 z-[1000]
    flex w-[300px] max-w-[calc(100%-24px)] flex-col
    gap-3 rounded-xl border border-[#13776f]/25
    bg-white/95 p-4
    shadow-[0_8px_30px_rgba(24,60,64,0.14)]
    backdrop-blur-md print:hidden
  "
      aria-label="Selected river streams"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#183c40]">
            Selected streams
          </h3>
          <p className="text-[11px] text-[#183c40]/60">
            {streams.length} {streams.length === 1 ? "stream" : "streams"}{" "}
            selected
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Clear selected streams"
          className="
        rounded-sm p-1.5 text-[#183c40]/50
        transition hover:bg-slate-100 hover:text-[#183c40]
      "
        >
          <X size={19} />
        </button>
      </div>

      {/* Stream list */}
      <div className="rounded-sm border border-[#13776f]/20 bg-[#13776f]/[0.04] p-2">
        <div className="mb-1 flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#183c40]">
            Stream list
          </span>
          <span className="text-[10px] text-[#183c40]/50">
            Click map to toggle
          </span>
        </div>

        <ul className="max-h-24 space-y-1 overflow-y-auto">
          {streams.map((stream) => (
            <li
              key={stream.id}
              className="
            flex items-center justify-between gap-2
            rounded-md px-2 py-1.5
            transition hover:bg-[#13776f]/[0.07]
          "
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#183c40]">
                  {stream.properties.name || "Unnamed stream"}
                </p>
                <p className="text-[10px] text-[#183c40]/55">
                  {stream.properties.waterway || "Unknown"}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onRemoveStream(Number(stream.id))}
                aria-label={`Remove ${stream.properties.name || "unnamed stream"} ${stream.id}`}
                className="
              shrink-0 rounded-md p-1 text-[#183c40]/50
              transition hover:bg-red-50 hover:text-red-600
            "
              >
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Buffer distance */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label
            htmlFor={sliderId}
            className="text-xs font-semibold text-[#183c40]"
          >
            Buffer distance
          </label>

          <span className="rounded-md border border-[#13776f]/20 bg-[#13776f]/10 px-2 py-1 text-xs font-semibold text-[#13776f]">
            {formatDistance(distance)}
          </span>
        </div>

        <InputField
          id={sliderId}
          type="range"
          min={MIN_BUFFER_METERS}
          max={MAX_BUFFER_METERS}
          step={1}
          value={distance}
          onChange={(event) => {
            setDistanceInput(null);
            onDistanceChange(Number(event.target.value));
          }}
          className="w-full cursor-pointer accent-[#13776f]"
        />

        <div className="flex justify-between text-[10px] text-[#183c40]/50">
          <span>{formatDistance(MIN_BUFFER_METERS)}</span>
          <span>{formatDistance(MAX_BUFFER_METERS)}</span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label
            htmlFor={`${sliderId}-input`}
            className="text-xs text-[#183c40]/80"
          >
            Custom distance (m)
          </label>

          <input
            id={`${sliderId}-input`}
            type="number"
            min={MIN_BUFFER_METERS}
            max={MAX_BUFFER_METERS}
            step={1}
            className="
          w-24 rounded-sm border border-[#13776f]/25
          bg-white px-2.5 py-1.5 text-right text-xs
          font-medium text-[#183c40] outline-none
          transition
          focus:border-[#13776f] focus:ring-2 focus:ring-[#13776f]/15
        "
            value={distanceInput ?? distance}
            aria-invalid={invalidDistance}
            aria-describedby={invalidDistance ? `${sliderId}-error` : undefined}
            onChange={(event) => {
              setDistanceInput(event.target.value);
              if (event.target.value !== "" && event.target.validity.valid) {
                onDistanceChange(event.target.valueAsNumber);
              }
            }}
          />
        </div>

        {invalidDistance && (
          <p
            id={`${sliderId}-error`}
            role="alert"
            className="text-[11px] text-red-600"
          >
            Enter a whole number between {MIN_BUFFER_METERS} and{" "}
            {MAX_BUFFER_METERS} metres.
          </p>
        )}
      </div>

      {/* Status */}
      <div
        className={`flex items-start gap-2 rounded-sm border p-2 text-[11px] ${
          error
            ? "border-red-200 bg-red-50 text-red-700"
            : "border-[#13776f]/15 bg-[#13776f]/[0.05] text-[#183c40]/75"
        }`}
      >
        {error ? (
          <>
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <span role="alert">{error}</span>
          </>
        ) : loading ? (
          <>
            <LoaderCircle
              size={14}
              className="mt-0.5 shrink-0 animate-spin text-[#13776f]"
            />
            <span role="status">Creating buffer...</span>
          </>
        ) : buffer ? (
          <>
            <CheckCircle2
              size={14}
              className="mt-0.5 shrink-0 text-[#13776f]"
            />
            <span role="status">
              Buffer area:{" "}
              <strong className="text-[#183c40]">
                {buffer.properties.area_km2.toLocaleString()} km²
              </strong>
            </span>
          </>
        ) : (
          <>
            <Info size={14} className="mt-0.5 shrink-0 text-[#13776f]" />
            <span role="status">
              Adjust the distance to preview the buffer area.
            </span>
          </>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-2">
        {error && (
          <Button
            variant="secondary"
            size="small"
            disabled={invalidDistance || loading}
            onClick={onRetry}
          >
            Retry
          </Button>
        )}

        <Button
          size="small"
          disabled={!buffer || loading || invalidDistance}
          onClick={() => {onUseBoundary(); setDmgAssessmentOpen(true);}}
        >
          Use as boundary
        </Button>
      </div>
    </section>
  );
}
