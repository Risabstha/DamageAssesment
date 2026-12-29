import type { Geometry } from "../../types/watershed";

export type DownloadFormat = "geojson" | "kml" | "shapefile";
export type BoundarySelection = { geometry: Geometry; label: string };
type BoundaryFeatureCollection = GeoJSON.FeatureCollection<Geometry, { name: string; [key: string]: unknown }>;

function createBoundaryGeoJson(selections: BoundarySelection[]): BoundaryFeatureCollection {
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
    features: geoJson.features.map((feature) => {
      const polygons = feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      return {
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: polygons.map((polygon) => polygon.map((ring, index) => {
            // Shapefiles require clockwise outer rings and counterclockwise holes.
            const area = ring.reduce((sum, point, i) => {
              const next = ring[(i + 1) % ring.length];
              return sum + point[0] * next[1] - next[0] * point[1];
            }, 0);
            return (index === 0 ? area > 0 : area < 0) ? [...ring].reverse() : ring;
          })),
        },
        properties: feature.properties,
      };
    }),
  };
}

function escapeXml(value: string) {
  const entities: Record<string, string> = {
    "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;",
  };
  return value.replace(/[<>&'"]/g, (character) => entities[character]);
}

function ringToKmlCoordinates(ring: GeoJSON.Position[]) {
  return ring.map((position) => position.slice(0, 3).join(",")).join(" ");
}

function polygonToKml(rings: GeoJSON.Position[][]) {
  const [outerRing, ...innerRings] = rings;
  const innerBoundaries = innerRings
    .map((ring) => `<innerBoundaryIs><LinearRing><coordinates>${ringToKmlCoordinates(ring)}</coordinates></LinearRing></innerBoundaryIs>`)
    .join("");
  return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${ringToKmlCoordinates(outerRing)}</coordinates></LinearRing></outerBoundaryIs>${innerBoundaries}</Polygon>`;
}

function createKml(geoJson: BoundaryFeatureCollection) {
  const placemarks = geoJson.features.map(({ geometry, properties }) => {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const polygonElements = polygons.map(polygonToKml).join("");
    const geometryElement = geometry.type === "Polygon"
      ? polygonElements : `<MultiGeometry>${polygonElements}</MultiGeometry>`;
    const data = Object.entries(properties)
      .filter(([key, value]) => key !== "name" && value !== undefined)
      .map(([key, value]) => {
        const text = value !== null && typeof value === "object" ? JSON.stringify(value) : String(value);
        return `<Data name="${escapeXml(key)}"><value>${escapeXml(text)}</value></Data>`;
      }).join("");
    const extendedData = data ? `<ExtendedData>${data}</ExtendedData>` : "";
    return `<Placemark><name>${escapeXml(properties.name)}</name>${extendedData}${geometryElement}</Placemark>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${placemarks}</Document></kml>`;
}

function isPolygonCoordinates(value: unknown): value is number[][][] {
  return Array.isArray(value) && value.length > 0 && value.every((ring: unknown) =>
    Array.isArray(ring) && ring.length >= 4 &&
    ring.every((position: unknown) =>
      Array.isArray(position) && position.length >= 2 &&
      position.every((coordinate: unknown) => typeof coordinate === "number" && Number.isFinite(coordinate))) &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]);
}

function isPolygonGeometry(value: unknown): value is Geometry {
  if (!value || typeof value !== "object" || !("type" in value) || !("coordinates" in value)) return false;
  if (value.type === "Polygon") return isPolygonCoordinates(value.coordinates);
  return value.type === "MultiPolygon" && Array.isArray(value.coordinates) &&
    value.coordinates.length > 0 && value.coordinates.every(isPolygonCoordinates);
}

export function floodGeoJsonToKml(value: unknown, name: string): string {
  if (!value || typeof value !== "object" || !("type" in value) ||
      value.type !== "FeatureCollection" || !("features" in value) || !Array.isArray(value.features)) {
    throw new Error("Flood result is not a valid GeoJSON feature collection.");
  }
  const features: BoundaryFeatureCollection["features"] = value.features.map((feature: unknown) => {
    if (!feature || typeof feature !== "object" || !("type" in feature) ||
        feature.type !== "Feature" || !("geometry" in feature) || !isPolygonGeometry(feature.geometry) ||
        !("properties" in feature) || (feature.properties !== null &&
          (typeof feature.properties !== "object" || Array.isArray(feature.properties)))) {
      throw new Error("Flood result contains an invalid polygon feature.");
    }
    const properties = feature.properties ? Object.fromEntries(Object.entries(feature.properties)) : {};
    return {
      type: "Feature",
      geometry: feature.geometry,
      properties: { ...properties, name: typeof properties.name === "string" ? properties.name : name },
    };
  });
  return createKml({ type: "FeatureCollection", features });
}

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

export async function downloadBoundaries(selections: BoundarySelection[], format: DownloadFormat, filename: string) {
  const geoJson = createBoundaryGeoJson(selections);
  if (format === "geojson") {
    downloadFile(new Blob([JSON.stringify(geoJson, null, 2)], { type: "application/geo+json" }), `${filename}.geojson`);
  } else if (format === "kml") {
    downloadFile(new Blob([createKml(geoJson)], { type: "application/vnd.google-earth.kml+xml" }), `${filename}.kml`);
  } else {
    const { zip } = await import("@mapbox/shp-write");
    const shapefile = await zip<"blob">(createShapefileGeoJson(geoJson), {
      filename,
      outputType: "blob",
      compression: "STORE",
      types: { polygon: filename },
    });
    downloadFile(shapefile, `${filename}.zip`);
  }
}
