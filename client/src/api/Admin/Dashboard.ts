import api from "../Api";




export interface DashboardCounts {
  user: number;
  detection_results: number;
  roles: number;
  admin?: number;
}

export async function getAllCounts() {
  return api.get<DashboardCounts>("/admin/dashboard/counts");
}