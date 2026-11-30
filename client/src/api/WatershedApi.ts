import api from "./Api";
import type {
  AnalysisResponse,
  Geometry,
  ReportHistory,
  ReportDetail,
} from "../types/watershed";

//? client -> geometry file (geojson format) to backend for analysis
export async function analyzeWatershed(
  boundary: { geometry: Geometry; name: string } | FormData,
) {
  return (await api.post<AnalysisResponse>("/watershed/analyze", boundary))
    .data;
}

export async function getReports(page: number, limit: number) {
  return (await api.get<ReportHistory>(`/watershed/history/${page}/${limit}`)).data;
}

export async function getReport(id: number) {
  return (await api.get<ReportDetail>(`/watershed/report/${id}`)).data;
}

export async function deleteReport(id: number) {
  return (await api.delete<{ success: boolean }>(`/watershed/report/${id}`))
    .data;
}

export async function renameReport(id: number, name: string) {
  return (
    await api.post<{ success: boolean; name: string }>(
      `/watershed/report/${id}/rename`,
      { name },
    )
  ).data;
}
