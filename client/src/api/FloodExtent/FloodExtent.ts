import api from "../Api";

export type FloodIndex = "NDVI" | "NDWI" | "MNDWI" | "NDWI_GAO";
export type BandRole = "green" | "nir" | "red" | "swir";
export type FloodConfig = {
  name?: string;
  index: FloodIndex;
  mode: "bands" | "stack";
  bandMap?: Partial<Record<BandRole, number>>;
  threshold: number;
  minPixels: number;
};

export type FloodResult = {
  jobId: string;
  index: FloodIndex;
  threshold: number;
  minPixels: number;
  polygons: number;
  areaHa: number | null;
  files: { geojson: string; maskTif: string; shapefile: string; preview: string };
};

export type FloodFileKind = keyof FloodResult["files"];

export type FloodHistoryItem = {
  id: string;
  name: string;
  spectral_indices: string;
  created_at: string;
  updated_at: string;
};

export type FloodHistory = {
  reports: FloodHistoryItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type FloodReport = FloodHistoryItem & {
  geometry: unknown;
  results: unknown;
  inputs: { mode: "bands" | "stack"; firstBand: number; secondBand: number; hasAoi: boolean } | null;
};

export type AdminFloodReport = FloodHistoryItem & {
  user_username: string | null;
  user_email: string | null;
  results: unknown;
};

export type AdminFloodReportPage = {
  reports: AdminFloodReport[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type AdminFloodReportDetail = AdminFloodReport & {
  geometry: unknown;
  results: unknown;
};

export async function listAdminReports(page: number, limit: number, email: string | null, signal?: AbortSignal) {
  const path = email ? `by-email/${page}/${limit}` : `${page}/${limit}`;
  return (await api.get<AdminFloodReportPage>(`/flood-extent/admin/reports/${path}`, {
    params: email ? { email } : undefined,
    signal,
  })).data;
}

export async function getAdminReportDetail(id: string, signal?: AbortSignal) {
  return (await api.get<AdminFloodReportDetail>(`/flood-extent/admin/report/${encodeURIComponent(id)}`, { signal })).data;
}

export async function renameAdminReport(id: string, name: string) {
  return (await api.put<{ success: boolean; name: string }>(
    `/flood-extent/admin/report/${encodeURIComponent(id)}/rename`, { name },
  )).data;
}

export async function deleteAdminReports(ids: string[]) {
  return (await api.delete<{ success: boolean; deleted: number }>(
    "/flood-extent/admin/reports/many", { data: { ids } },
  )).data;
}

export function isFloodResult(value: unknown): value is FloodResult {
  if (!value || typeof value !== "object" || !("files" in value) ||
      !value.files || typeof value.files !== "object") return false;
  const files = value.files;
  return "jobId" in value && typeof value.jobId === "string" &&
    "index" in value && (value.index === "NDWI" || value.index === "MNDWI" || value.index === "NDVI" || value.index === "NDWI_GAO") &&
    "threshold" in value && typeof value.threshold === "number" && Number.isFinite(value.threshold) &&
    "minPixels" in value && typeof value.minPixels === "number" && Number.isInteger(value.minPixels) &&
    "polygons" in value && typeof value.polygons === "number" && Number.isInteger(value.polygons) &&
    "areaHa" in value && (value.areaHa === null || (typeof value.areaHa === "number" && Number.isFinite(value.areaHa))) &&
    "geojson" in files && typeof files.geojson === "string" &&
    "maskTif" in files && typeof files.maskTif === "string" &&
    "shapefile" in files && typeof files.shapefile === "string" &&
    "preview" in files && typeof files.preview === "string";
}

export async function getHistory(page: number, limit: number) {
  return (await api.get<FloodHistory>(`/flood-extent/history/${page}/${limit}`)).data;
}

export async function getReport(id: string) {
  return (await api.get<FloodReport>(`/flood-extent/report/${id}`)).data;
}

export async function analyze(config: FloodConfig, files: Partial<Record<BandRole | "stack" | "aoi", File>>) {
  const body = new FormData();
  body.append("config", JSON.stringify(config));
  for (const [role, file] of Object.entries(files)) {
    body.append(role, file);
  }
  return (await api.post<FloodResult>("/flood-extent/analyze", body)).data;
}

export async function recalculate(jobId: string, threshold: number, minPixels: number) {
  return (await api.post<FloodResult>(`/flood-extent/${jobId}/recalculate`, { threshold, minPixels })).data;
}

export async function rename(jobId: string, name: string) {
  return (await api.put<{ success: boolean; name: string }>(`/flood-extent/report/${jobId}/rename`, { name })).data;
}

export async function deleteReport(jobId: string) {
  return (await api.delete<{ success: boolean }>(`/flood-extent/report/${jobId}`)).data;
}

export async function getResultFile(path: string, signal?: AbortSignal) {
  if (!path.startsWith("/api/flood-extent/results/")) {
    throw new Error("Invalid flood result path.");
  }
  return (await api.get<Blob>(path.slice(4), { responseType: "blob", signal })).data;
}