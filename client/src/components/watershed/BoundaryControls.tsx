import { useId, useState } from "react";
import Button from "../common/Button";
import InputField from "../common/InputField";
import type { Geometry } from "../../types/watershed";

type Selection = { geometry: Geometry; label: string };
type DownloadFormat = "geojson" | "kml" | "shapefile";
type BoundaryFeatureCollection = GeoJSON.FeatureCollection<
  Geometry,
  { name: string }
>;

function createBoundaryGeoJson(
  selections: Selection[],
): BoundaryFeatureCollection {
  return {
    type: "FeatureCollection",
    features: selections.map(({ geometry, label }) => ({
      type: "Feature",
      geometry,
      properties: { name: label },
    })),
  };
}

function createShapefileGeoJson(
  geoJson: BoundaryFeatureCollection,
): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { name: string }> {
  return {
    type: "FeatureCollection",
    features: geoJson.features.map((feature) => ({
      type: "Feature",
      geometry:
        feature.geometry.type === "Polygon"
          ? {
              type: "MultiPolygon",
              coordinates: [feature.geometry.coordinates],
            }
          : feature.geometry,
      properties: feature.properties,
    })),
  };
}

function escapeXml(value: string) {
  return value.replace(/[<>&'"]/g, (character) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      "'": "&apos;",
      '"': "&quot;",
    };
    return entities[character];
  });
}

function ringToKmlCoordinates(ring: GeoJSON.Position[]) {
  return ring.map((position) => position.slice(0, 3).join(",")).join(" ");
}

function polygonToKml(rings: GeoJSON.Position[][]) {
  const [outerRing, ...innerRings] = rings;
  const innerBoundaries = innerRings
    .map(
      (ring) =>
        `<innerBoundaryIs><LinearRing><coordinates>${ringToKmlCoordinates(ring)}</coordinates></LinearRing></innerBoundaryIs>`,
    )
    .join("");

  return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${ringToKmlCoordinates(outerRing)}</coordinates></LinearRing></outerBoundaryIs>${innerBoundaries}</Polygon>`;
}

function createKml(geoJson: BoundaryFeatureCollection) {
  const placemarks = geoJson.features
    .map(({ geometry, properties }) => {
      const polygons =
        geometry.type === "Polygon"
          ? [geometry.coordinates]
          : geometry.coordinates;
      const polygonElements = polygons.map(polygonToKml).join("");
      const geometryElement =
        geometry.type === "Polygon"
          ? polygonElements
          : `<MultiGeometry>${polygonElements}</MultiGeometry>`;

      return `<Placemark><name>${escapeXml(properties.name)}</name>${geometryElement}</Placemark>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${placemarks}</Document></kml>`;
}

type Props = {
  selections: Selection[];
  busy: boolean;
  name: string;
  onNameChange: (name: string) => void;
  onFile: (file: File | undefined) => void;
  onClear: () => void;
  onRemove: (index: number) => void;
  onAnalyze: () => void;
};

export default function BoundaryControls({
  selections,
  busy,
  name,
  onNameChange,
  onFile,
  onClear,
  onRemove,
  onAnalyze,
}: Props) {
  const fileInputId = useId();
  const nameInputId = useId();
  const downloadFormatId = useId();
  const [downloadFormat, setDownloadFormat] =
    useState<DownloadFormat>("geojson");
  const [downloadError, setDownloadError] = useState("");
  const nameLength = name.trim().length;
  const invalidName = nameLength > 0 && (nameLength < 4 || nameLength > 48);

  function downloadFile(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function downloadSelectedPolygons() {
    setDownloadError("");

    try {
      const geoJson = createBoundaryGeoJson(selections);
      if (downloadFormat === "geojson") {
        downloadFile(
          new Blob([JSON.stringify(geoJson, null, 2)], {
            type: "application/geo+json",
          }),
          "boundary.geojson",
        );
      } else if (downloadFormat === "kml") {
        downloadFile(
          new Blob([createKml(geoJson)], {
            type: "application/vnd.google-earth.kml+xml",
          }),
          "boundary.kml",
        );
      } else {
        const { zip } = await import("@mapbox/shp-write");
        const shapefile = await zip<"blob">(createShapefileGeoJson(geoJson), {
          filename: "boundary",
          outputType: "blob",
          compression: "STORE",
          types: { polygon: "boundary" },
        });
        downloadFile(shapefile, "boundary.zip");
      }
    } catch (error) {
      setDownloadError(
        error instanceof Error
          ? `Could not create the download: ${error.message}`
          : "Could not create the download.",
      );
    }
  }

  return (
    <>
      {/* <section className="mt-[0.8rem] px-6 py-[22px] print:hidden border-b border-[#dce5e8]">
        <h2 className="mb-3 text-[1rem] font-bold tracking-[.07em] uppercase">
          Define boundary
        </h2>
        <p className="mt-2 mb-3 text-[.87rem] leading-[1.5]">
          Draw or upload up to 3 polygons. Multiple polygons are analyzed where
          they all overlap.
        </p>
        <div className="flex space-x-2">
          <label
            htmlFor={fileInputId}
            className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3
            rounded-md border border-[#CBD5CC]
            bg-[#F7F9F6] p-2
            text-sm text-[#34443B]
            shadow-sm
            transition-all duration-200
            hover:border-[#477A59]
            hover:bg-[#F0F5F0]
            focus-within:border-[#477A59]
            focus-within:ring-2
            focus-within:ring-[#477A59]/20"
          >
            <input
              id={fileInputId}
              className="sr-only"
              aria-label="Upload boundary"
              type="file"
              accept=".geojson,.json,.zip"
              disabled={busy || selections.length >= 3}
              onChange={(event) => {
                onFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <span className="shrink-0 font-semibold">Choose</span>
            <span className="truncate font-bold">
              GeoJSON or zipped shapefile
            </span>
          </label>
          <Button
            variant="secondary"
            onClick={onClear}
            disabled={busy}
            size="small"
            className=""
          >
            Clear
          </Button>
        </div>

        <p className="mt-1  text-[.78rem] leading-[1.5] font-bold text-[#71858b] [overflow-wrap:anywhere]">
          {selections.length} of 3 polygons selected
        </p>
        <ul className="mt-2 space-y-1 ">
          {selections.map(({ label }, index) => (
            <li
              key={index}
              className="flex items-center justify-between gap-2 text-sm"
            >
              <span className="truncate">{label}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRemove(index)}
                aria-label={`Remove polygon ${index + 1}`}
                className="text-[#a33432]"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        {selections.length > 0 && (
          <>
            <div className="mt-2 flex gap-2">
              <label htmlFor={downloadFormatId} className="sr-only">
                Download format
              </label>
              <select
                id={downloadFormatId}
                value={downloadFormat}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (
                    value === "geojson" ||
                    value === "kml" ||
                    value === "shapefile"
                  )
                    setDownloadFormat(value);
                }}
                className="min-w-0 flex-1 rounded-md border border-[#CBD5CC] bg-white px-2 text-sm text-[#34443B]"
              >
                <option value="geojson">GeoJSON (.geojson)</option>
                <option value="kml">KML (.kml)</option>
                <option value="shapefile">Shapefile (.zip)</option>
              </select>
              <Button
                variant="secondary"
                size="small"
                onClick={() => void downloadSelectedPolygons()}
              >
                Download
              </Button>
            </div>
            {downloadFormat === "shapefile" && (
              <p className="mt-1 text-[.75rem] text-[#71858b]">
                Shapefile files are packaged together in a ZIP archive.
              </p>
            )}
            {downloadError && (
              <p role="alert" className="mt-1 text-sm text-[#a33432]">
                {downloadError}
              </p>
            )}
          </>
        )}
        <label
          htmlFor={nameInputId}
          className="mt-4 mb-1 block text-[.8rem] font-semibold text-[#34443b]"
        >
          Report name (optional)
        </label>
        <InputField
          id={nameInputId}
          type="text"
          value={name}
          maxLength={200}
          disabled={busy}
          placeholder="e.g. Flood assessment"
          onChange={(event) => onNameChange(event.target.value)}
        />
        <p className="mt-1 text-[.75rem] text-[#71858b]">
          (provide a report name before analyzing the polygon)
        </p>
        <Button
          className="mt-5 text-center"
          disabled={busy || selections.length === 0}
          onClick={onAnalyze}
        >
          {busy ? "Analyzing…" : "Analyze Polygon"}
        </Button>
      </section> */}

      <section className="mt-3 border-b border-[#dce5e8] px-5 py-6 print:hidden">
        <h2 className="mb-3 text-base font-bold uppercase tracking-[0.07em] text-[#183c40]">
          Define boundary
        </h2>

        <p className="mb-3 text-[13px] leading-[1.5] text-[#34443b]">
          Draw or upload up to 3 polygons. Multiple polygons are analyzed where
          they all overlap.
        </p>

        {/* Upload boundary */}
        <div className="flex gap-2">
          <label
            htmlFor={fileInputId}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3
      rounded-md border border-[#CBD5CC] bg-[#F7F9F6] px-2 py-2
      text-[13px] text-[#34443B] shadow-sm transition-colors
      hover:border-[#477A59] hover:bg-[#F0F5F0]
      focus-within:ring-2 focus-within:ring-[#477A59]/20"
          >
            <input
              id={fileInputId}
              className="sr-only"
              aria-label="Upload boundary"
              type="file"
              accept=".geojson,.json,.zip"
              disabled={busy || selections.length >= 3}
              onChange={(event) => {
                onFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />

            <span className="shrink-0 font-semibold">Choose</span>
            <span className="truncate font-bold">
              GeoJSON or zipped shapefile
            </span>
          </label>

          <Button
            variant="secondary"
            size="small"
            onClick={onClear}
            disabled={busy}
            className="shrink-0"
          >
            Clear
          </Button>
        </div>

        <p className="mt-2 text-[12px] text-center font-bold leading-[1.5] text-[#71858b]">
          {selections.length} of 3 polygons selected
        </p>

        {/* Selected polygons */}
        <ul className="mt-2 space-y-1">
          {selections.map(({ label }, index) => (
            <li
              key={index}
              className="flex items-center font-semibold justify-between w-[70%] justify-self-center gap-2 text-[13px]"
            >
              <span className="truncate text-[#34443b]">{label}</span>

              <button
                type="button"
                disabled={busy}
                onClick={() => onRemove(index)}
                aria-label={`Remove polygon ${index + 1}`}
                className="shrink-0 text-[#c72725] transition-colors hover:text-[#571b1b]"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>

        {/* Download options */}
        {selections.length > 0 && (
          <>
            <div className="mt-5 flex gap-2">
              <label htmlFor={downloadFormatId} className="sr-only">
                Download format
              </label>

              <select
                id={downloadFormatId}
                value={downloadFormat}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (
                    value === "geojson" ||
                    value === "kml" ||
                    value === "shapefile"
                  ) {
                    setDownloadFormat(value);
                  }
                }}
                className="h-10 min-w-0 flex-1 rounded-md border
          border-[#CBD5CC] bg-white px-2 text-[13px] text-[#34443B]
          outline-none transition-colors focus:border-[#477A59]
          focus:ring-2 focus:ring-[#477A59]/15"
              >
                <option value="geojson">GeoJSON (.geojson)</option>
                <option value="kml">KML (.kml)</option>
                <option value="shapefile">Shapefile (.zip)</option>
              </select>

              <Button
                variant="secondary"
                size="small"
                onClick={() => void downloadSelectedPolygons()}
                className="shrink-0 flex justify-center items-center"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide lucide-download preview-icon"
                >
                  <path d="M12 15V3" />
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <path d="m7 10 5 5 5-5" />
                </svg>
              </Button>
            </div>

            {downloadFormat === "shapefile" && (
              <p className="mt-1 text-xs text-[#71858b]">
                Shapefile files are packaged together in a ZIP archive.
              </p>
            )}

            {downloadError && (
              <p role="alert" className="mt-1 text-sm text-[#a33432]">
                {downloadError}
              </p>
            )}
          </>
        )}

        {/* Report name */}
        <label
          htmlFor={nameInputId}
          className="mb-1 mt-6 block text-[12px] font-semibold text-[#34443b]"
        >
          Report name (optional)
        </label>

        <InputField
          id={nameInputId}
          type="text"
          value={name}
          disabled={busy}
          placeholder="e.g. Flood assessment"
          onChange={(event) => onNameChange(event.target.value)}
          className="w-full"
          aria-invalid={invalidName}
          aria-describedby={`${nameInputId}-hint`}
        />

        <p id={`${nameInputId}-hint`} role={invalidName ? "alert" : undefined}
          className={`mt-1 text-[11px] ${invalidName ? "text-[#a33432]" : "text-[#71858b]"}`}>
          If provided, the name must be 4 to 48 characters.
        </p>

        {/* Analyze */}
        <Button
          className="mt-6 w-full text-center"
          disabled={busy || selections.length === 0 || invalidName}
          onClick={onAnalyze}
        >
          {busy ? "Analyzing…" : "Analyze Polygon"}
        </Button>
      </section>
    </>
  );
}
