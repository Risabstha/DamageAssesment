import api from "../Api";

export type User = { username: string; email: string };
export type AuthIdentity = User & { public_id: string; remainingAttempts?: number };
type Session = (User & { id: string }) | { id: null; username: null; email: null };
type ResetMessage = { success: true; message: string };

//? GET user record (current session) for page where user are allowed without signing in (authentication optional)
export async function getSession() {
  return (await api.get<Session>("/auth/me")).data;       //* returns null which doesn't trigger an authentication error on analysis page
}

//? GET user record (current session) for page where user must be signed in (authentication required)
export async function getSessionUser() {
  return (await api.get<Session>("/user/me")).data;      //* returns 403 (please sign in) if not authenticated
}

export async function login(email: string, password: string) {
  return (await api.post<AuthIdentity>("/auth/login", { email, password })).data;
}

export async function register(username: string, email: string, password: string, confirmPassword: string) {
  return (await api.post<ResetMessage>("/auth/register", { username, email, password, confirmPassword })).data;
}

export async function verifyEmail(token: string) {
  return (await api.post<ResetMessage>("/auth/verify-email", { token })).data;
}

export async function resendVerification(email: string) {
  return (await api.post<ResetMessage>("/auth/resend-verification", { email })).data;
}

export async function logout() {
  return (await api.post<{ success: boolean }>("/auth/logout")).data;
}

export async function updateProfile(username: string) {
  return (await api.put<{ message: string }>("/user/update-profile", { username })).data;
}

export async function updatePassword(input: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}) {
  return (await api.put<{ success: boolean; message: string }>("/user/update-password", input)).data;
}

export async function requestPasswordReset(email: string) {
  return (await api.post<ResetMessage>("/auth/forgetPassword", { email })).data;
}

export async function resendPasswordResetOtp(email: string) {
  return (await api.post<ResetMessage>("/auth/resendOTP", { email })).data;
}

export async function verifyPasswordResetOtp(email: string, otp: string) {
  return (await api.post<{ success: true; resetToken: string; expiresIn: number }>(
    "/auth/verifyOTP", { email, otp },
  )).data;
}

export async function resetPassword(
  email: string, resetToken: string, newPassword: string, confirmPassword: string,
) {
  return (await api.post<ResetMessage & { notificationSent: boolean }>(
    "/auth/resetPassword", { email, resetToken, newPassword, confirmPassword },
  )).data;
}
