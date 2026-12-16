import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, errorMessage } from "../../api/Api";
import { resendVerification, verifyEmail } from "../../api/Auth/UserAuthApi";

type Status = "ready" | "success" | "expired" | "invalid" | "error";
const button = "w-full rounded-xl bg-gradient-to-r from-red-600 to-red-700 px-4 py-3 text-sm font-semibold text-white hover:from-red-700 hover:to-red-600 disabled:cursor-not-allowed disabled:opacity-50";

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token] = useState(() => params.get("token") ?? "");
  const [status, setStatus] = useState<Status>(() => /^[0-9a-f]{64}$/.test(token) ? "ready" : "invalid");
  const [message, setMessage] = useState(() => /^[0-9a-f]{64}$/.test(token) ? "" : "This verification link is invalid.");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await verifyEmail(token);
      setStatus("success");
      setMessage(result.message);
      navigate("/verify-email", { replace: true });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      setStatus(code === "VERIFICATION_EXPIRED" ? "expired" : code === "VERIFICATION_INVALID" ? "invalid" : "error");
      setMessage(errorMessage(error, "Could not verify your email. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setResendMessage("");
    setResendError("");
    try {
      const result = await resendVerification(email.trim());
      setResendMessage(result.message);
    } catch (error) {
      setResendError(errorMessage(error, "Could not request a verification email."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#111114] px-4 py-10 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-white/15 bg-[#19191d] p-6 shadow-2xl sm:p-8">
        <h1 className="text-2xl font-bold">Verify your email</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          {status === "success" ? "Your account is ready." : "Confirm your email address to activate your account."}
        </p>
        {message && (
          <p role={status === "success" ? "status" : "alert"} className={`mt-5 rounded-xl border p-3 text-sm ${status === "success" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-red-500/30 bg-red-500/10 text-red-300"}`}>
            {message}
          </p>
        )}
        {(status === "ready" || status === "error") && (
          <button type="button" disabled={busy} className={`${button} mt-6`} onClick={() => void confirm()}>
            {busy ? "Verifying…" : "Confirm email"}
          </button>
        )}
        {status !== "success" && (
          <form onSubmit={event => void resend(event)} className="mt-7 space-y-3 border-t border-white/10 pt-5">
            <label htmlFor="verification-email" className="block text-sm font-medium text-slate-300">Need a new link? Enter your email</label>
            <input id="verification-email" type="email" autoComplete="email" required maxLength={254} value={email}
              disabled={busy} onChange={event => setEmail(event.target.value)}
              className="w-full rounded-xl border border-white/20 bg-black px-4 py-3 text-sm text-slate-100 focus:border-slate-300 focus:outline-none disabled:opacity-60" />
            <button type="submit" disabled={busy} className={button}>{busy ? "Please wait…" : "Send a new verification email"}</button>
            {resendMessage && <p role="status" className="text-sm text-emerald-300">{resendMessage}</p>}
            {resendError && <p role="alert" className="text-sm text-red-300">{resendError}</p>}
          </form>
        )}
        <Link to="/" className="mt-6 inline-block text-sm font-semibold text-slate-300 hover:text-white">Return to sign in</Link>
      </section>
    </main>
  );
}
