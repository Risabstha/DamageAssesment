import api from "../Api";

export type UserRole = "user" | "admin" | "superadmin";
export type UserFilter = "all" | UserRole | "verified" | "unverified";

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  email_verified: boolean;
  role?: UserRole;
  created_at: string;
  updated_at: string;
}

export interface UserPage {
  users: AdminUser[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export async function listUsers(page: number, limit: number, signal?: AbortSignal, filter: UserFilter = "all") {
  const path = filter === "all" ? "list"
    : filter === "verified" || filter === "unverified" ? filter
      : `role/${filter}`;
  return (await api.get<UserPage>(`/user/${path}/${page}/${limit}`, { signal })).data;
}

export async function findUserByEmail(email: string, signal?: AbortSignal) {
  return (await api.get<AdminUser>("/user/email", { params: { email }, signal })).data;
}

export async function updateUser(id: string, changes: { username?: string; role?: UserRole }) {
  return (await api.put<{ message: string }>(`/user/${encodeURIComponent(id)}`, changes)).data;
}

export async function verifyUser(id: string) {
  return (await api.put<{ message: string }>(`/user/${encodeURIComponent(id)}/verify`)).data;
}

export async function deleteUser(id: string) {
  return (await api.delete<{ message: string }>(`/user/${encodeURIComponent(id)}`)).data;
}

export async function deleteUsers(ids: string[]) {
  return (await api.delete<{ message: string }>("/user/many", { data: { ids } })).data;
}
