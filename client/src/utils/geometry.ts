import type { Geometry } from "../types/watershed";

export function extractGeometry(value: unknown): Geometry {
  if (!value || typeof value !== "object") throw new Error("Invalid GeoJSON.");
  const obj = value as Record<string, unknown>;
  if (obj.type === "Feature") return extractGeometry(obj.geometry);
  if (
    obj.type === "FeatureCollection" &&
    Array.isArray(obj.features) &&
    obj.features.length
  )
    return extractGeometry(obj.features[0]);
  if (isGeometry(value)) return value;
  throw new Error("Expected a Polygon or MultiPolygon.");
}

export function combineFloodExtent(value: unknown): GeoJSON.MultiPolygon {
  if (
    !value || typeof value !== "object" || !("type" in value) ||
    value.type !== "FeatureCollection" || !("features" in value) ||
    !Array.isArray(value.features) || value.features.length === 0
  ) {
    throw new Error("Flood result contains no polygon features.");
  }
  const coordinates: GeoJSON.MultiPolygon["coordinates"] = [];
  for (const feature of value.features) {
    if (!feature || typeof feature !== "object" || feature.type !== "Feature") {
      throw new Error("Flood result contains an invalid feature.");
    }
    const geometry: unknown = feature.geometry;
    if (!geometry || typeof geometry !== "object" || !isGeometry(geometry)) {
      throw new Error("Expected a Polygon or MultiPolygon.");
    }
    if (geometry.type === "Polygon") coordinates.push(geometry.coordinates);
    else for (const polygon of geometry.coordinates) coordinates.push(polygon);
  }
  if (coordinates.length === 0) throw new Error("Flood result contains no polygons.");
  return { type: "MultiPolygon", coordinates };
}

function isGeometry(value: object): value is Geometry {
  return (
    "type" in value &&
    (value.type === "Polygon" || value.type === "MultiPolygon") &&
    "coordinates" in value &&
    Array.isArray(value.coordinates)
  );
}
