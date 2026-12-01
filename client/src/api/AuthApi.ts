import api from "./Api";

export type AuthIdentity = { public_id: string; username: string; remainingAttempts?: number };
type ResetMessage = { success: true; message: string };

export async function getSession() {
  return (await api.get<{ public_id: string | null; username: string | null }>("/auth/me")).data;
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
