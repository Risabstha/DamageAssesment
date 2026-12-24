import { useId, useState } from "react";
import { Download, Map } from "lucide-react";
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
      <section className="space-y-4 px-5 py-5 print:hidden">
        <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#60777b]">
          <Map size={14} aria-hidden="true" className="text-[#12776f]" />
          Define boundary
        </h2>

        <p className="text-xs leading-5 text-[#60777b]">
          Draw or upload up to 3 polygons. Multiple polygons are analyzed where
          they all overlap.
        </p>

        {/* Upload boundary */}
        <div className="flex gap-2">
          <label
            htmlFor={fileInputId}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border border-dashed border-[#cbd5cc] bg-white p-2 text-xs text-[#60777b] transition-colors hover:border-[#12776f]/60 focus-within:ring-2 focus-within:ring-[#12776f]/20"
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

            <span className="shrink-0 rounded-md bg-[#edf3f3] px-3 py-1.5 font-semibold text-[#12776f]">Choose</span>
            <span className="truncate font-semibold">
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

        <p className="text-xs leading-5 text-[#60777b]">
          {selections.length} of 3 polygons selected
        </p>

        {/* Selected polygons */}
        <ul className="space-y-2">
          {selections.map(({ label }, index) => (
            <li
              key={index}
              className="flex items-center justify-between gap-2 rounded-lg border border-[#dce5e8] bg-[#f2f7f7] px-3 py-2 text-xs"
            >
              <span className="truncate text-[#34443b]">{label}</span>

              <button
                type="button"
                disabled={busy}
                onClick={() => onRemove(index)}
                aria-label={`Remove polygon ${index + 1}`}
                className="shrink-0 font-semibold text-[#a33432] transition-colors hover:text-[#772522] disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>

        {/* Download options */}
        {selections.length > 0 && (
          <>
            <div className="flex gap-2">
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
                className="min-w-0 flex-1 rounded-md border border-[#cbd5cc] bg-white px-3 py-2 text-sm text-[#183c40] transition-colors focus:border-[#12776f] focus:outline-none focus:ring-2 focus:ring-[#12776f]/20"
              >
                <option value="geojson">GeoJSON (.geojson)</option>
                <option value="kml">KML (.kml)</option>
                <option value="shapefile">Shapefile (.zip)</option>
              </select>

              <Button
                variant="secondary"
                size="small"
                aria-label="Download selected boundaries"
                onClick={() => void downloadSelectedPolygons()}
                className="shrink-0 flex justify-center items-center"
              >
                <Download size={18} aria-hidden="true" />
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
          className="block text-xs font-semibold text-[#183c40]"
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
          className="w-full text-center cursor-pointer"
          disabled={busy || selections.length === 0 || invalidName}
          onClick={onAnalyze}
        >
          {busy ? "Analyzing…" : "Analyze Polygon"}
        </Button>
      </section>
    </>
  );
}
