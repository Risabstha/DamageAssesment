import api from "../Api";
import type {
  AnalysisResponse,
  Geometry,
  MapLayers,
  ReportHistory,
  ReportDetail,
} from "../../types/watershed";

//? client -> geometry file (geojson format) to backend for analysis
export async function analyzeWatershed(
  boundary: { geometry: Geometry; name: string } | { geometries: Geometry[]; name: string } | FormData,
) {
  return (await api.post<AnalysisResponse>("/watershed/analyze", boundary))
    .data;
}

export async function uploadBoundary(file: File) {
  const body = new FormData();
  body.append("file", file);
  return (await api.post<{ geometries: Geometry[] }>("/watershed/boundary", body)).data;
}

export async function getReports(page: number, limit: number) {
  return (await api.get<ReportHistory>(`/watershed/history/${page}/${limit}`)).data;
}

export async function getReport(id: string) {
  return (await api.get<ReportDetail>(`/watershed/report/${id}`)).data;
}

export async function getReportLayers(id: string) {
  return (await api.get<MapLayers>(`/watershed/report/${id}/layers`)).data;
}

export async function deleteReport(id: string) {
  return (await api.delete<{ success: boolean }>(`/watershed/report/${id}`))
    .data;
}

export async function renameReport(id: string, name: string) {
  return (
    await api.post<{ success: boolean; name: string }>(
      `/watershed/report/${id}/rename`,
      { name },
    )
  ).data;
}
