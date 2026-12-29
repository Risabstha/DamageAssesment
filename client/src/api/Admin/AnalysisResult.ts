import api from "../Api";
import type { Geometry, Results } from "../../types/watershed";

export interface AdminReport {
  id: string;
  user_username: string | null;
  user_email: string | null;
  name: string;
  area_km2: number;
  geometry?: unknown;
  created_at: string;
  updated_at: string;
}

export interface AdminReportDetail extends AdminReport {
  geometry: Geometry;
  results: Results;
}

export interface AdminReportPage {
  reports: AdminReport[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export async function listReports(page: number, limit: number, email: string | null, signal?: AbortSignal) {
  const path = email ? `by-email/${page}/${limit}` : `${page}/${limit}`;
  return (await api.get<AdminReportPage>(`/watershed/admin/reports/${path}`, {
    params: email ? { email } : undefined,
    signal,
  })).data;
}

export async function getReportDetail(id: string, signal?: AbortSignal) {
  return (await api.get<AdminReportDetail>(`/watershed/admin/report/${encodeURIComponent(id)}`, { signal })).data;
}

export async function renameReport(id: string, name: string) {
  return (await api.post<{ success: boolean; name: string }>(
    `/watershed/admin/report/${encodeURIComponent(id)}/rename`, { name },
  )).data;
}

export async function deleteReports(ids: string[]) {
  return (await api.delete<{ success: boolean; deleted: number }>(
    "/watershed/admin/reports/many", { data: { ids } },
  )).data;
}