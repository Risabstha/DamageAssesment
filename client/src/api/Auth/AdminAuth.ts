import api from "../Api";



export async function loginAdmin(
  {email, password}: {email: string; password: string},
  signal: AbortSignal,            //* lets the client cancel an API request that is no longer needed. It’s passed to Axios as an option—not sent as request data.
) {
  return (
    await api.post(
      "/auth/login/admin",
      { email, password },
      { signal },
    )
  );
}


export async function logout() {
  return (await api.post<{ success: boolean }>("/auth/logout/admin"));
}


export async function getAdminById() {
  return api.get<{ id: string; username: string; email: string; role: "admin" | "superadmin" }>("/user/me/admin");
}

export async function updateAdminProfile(username: string) {
  return (await api.put<{ message: string }>("/user/update-profile/admin", { username })).data;
}

export async function updateAdminPassword(input: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}) {
  return (await api.put<{ success: boolean; message: string }>("/user/update-password/admin", input)).data;
}