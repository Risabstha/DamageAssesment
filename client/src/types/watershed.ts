export type Geometry = GeoJSON.Polygon | GeoJSON.MultiPolygon
export type AnalysisError = { error: string }

export type Results = {
  area_km2: number
  population: { total: number; cell_count: number } | AnalysisError
  buildings: { total: number; by_type: { type: string; count: number }[] } | AnalysisError
  wards: { ward_count: number; district_count: number; municipalities: string[]; wards: { district: string; municipality: string; ward_number: string | number; area_sqkm: number }[] } | AnalysisError
  lulc: { class_name: string; area_km2: number; percentage: number; color: string }[] | AnalysisError
  lulc_overlay: { image: string; bounds: [[number, number], [number, number]] } | AnalysisError | null
}

export type Report = { id: number; public_id: string; name: string; area_km2: number; created_at: string }
export type ReportHistory = { reports: Report[]; page: number; limit: number; total: number; totalPages: number }
export type WardProperties = {
  district: string
  municipality: string
  ward_number: string
  area_km2: number | AnalysisError
  population: number | AnalysisError
  buildings: number | AnalysisError
}
export type WardBoundaries = GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, WardProperties>
// Not part of the stored results: sent with a new analysis and reloaded when a saved report is opened.
// A layer above its limit has `exceeded: true` and no geometry.
export type MapLayers = {
  buildings: { limit: number; exceeded: boolean; footprints: GeoJSON.MultiPolygon | null } | AnalysisError
  wards: { limit: number; exceeded: boolean; boundaries: WardBoundaries | null } | AnalysisError
}
export type ReportDetail = Report & { user_public_id: string; geometry: Geometry; results: Results }
export type AnalysisResponse = { results: Results; geometry: Geometry; report_id: number | null; report_public_id: string | null; layers: MapLayers }
