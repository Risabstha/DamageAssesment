import { useEffect, useId, useRef, useState } from "react";
import type { ComponentProps, SubmitEvent } from "react";
import { ApiError, errorMessage } from "../api/Api";
import * as authApi from "../api/Auth/UserAuthApi";

type View =
  | "login"
  | "register"
  | "verifyAccount"
  | "verificationSent"
  | "email"
  | "otp"
  | "reset"
  | "complete";
type Props = {
  initialView: "login" | "register";
  onClose: () => void;
  onAuthenticated: (user: authApi.User) => void;
};

const INPUT_STYLE =
  "w-full rounded-xl border border-white/20 bg-black px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300 disabled:opacity-60";
const PRIMARY_STYLE =
  "w-full cursor-pointer rounded-xl bg-gradient-to-r from-red-600 to-red-700 px-4 py-3 text-sm font-semibold text-white hover:from-red-700 hover:to-red-600 disabled:cursor-not-allowed disabled:opacity-50";
const LINK_STYLE =
  "cursor-pointer text-sm font-semibold text-slate-200 hover:text-white disabled:cursor-not-allowed disabled:opacity-50";
const PASSWORD_HELP =
  "Password must consist of uppercase, lowercase and a number, and no whitespace.";

function AuthField({
  label,
  type = "text",
  ...props
}: ComponentProps<"input"> & { label: string }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-300">
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={id}
          type={type === "password" && show ? "text" : type}
          className={`${INPUT_STYLE} ${type === "password" ? "pr-16" : ""}`}
        />
        {type === "password" && (
          <button
            type="button"
            disabled={props.disabled}
            aria-label={`${show ? "Hide" : "Show"} ${label.toLowerCase()}`}
            aria-pressed={show}
            onClick={() => setShow(!show)}
            className="absolute inset-y-0 right-3 cursor-pointer text-xs text-slate-300 hover:text-white"
          >
            {show ? "Hide" : "Show"}
          </button>
        )}
      </div>
    </div>
  );
}

function passwordError(password: string, confirmation: string): string | null {
  if (
    password.length < 8 ||
    password.length > 100 ||
    /\s/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password)
  )
    return PASSWORD_HELP;
  if (password !== confirmation) return "Passwords do not match.";
  return null;
}

export default function AuthModal({
  initialView,
  onClose,
  onAuthenticated,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const otpInputs = useRef<(HTMLInputElement | null)[]>([]);
  const [view, setView] = useState<View>(initialView);
  const [verificationReturn, setVerificationReturn] = useState<
    "login" | "register"
  >(initialView);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [otp, setOtp] = useState<string[]>(["", "", "", "", "", ""]);
  const [grant, setGrant] = useState<{
    token: string;
    expiresAt: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(
    null,
  );
  const [retryAt, setRetryAt] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const grantExpired = !grant || now >= grant.expiresAt;
  const disabled = busy || retrySeconds > 0;
  const recovery =
    view === "email" ||
    view === "otp" ||
    view === "reset" ||
    view === "complete";
  const step = view === "email" ? 1 : view === "otp" ? 2 : 3;
  const title =
    view === "login"
      ? "Welcome back"
      : view === "register"
        ? "Create your account"
        : view === "verifyAccount"
          ? "Verify account"
          : view === "verificationSent"
            ? "Check your email"
            : view === "email"
              ? "Forgot password?"
              : view === "otp"
                ? "Check your email"
                : view === "reset"
                  ? "Reset password"
                  : "Password updated";

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(interval);
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      document.body.style.overflow = overflow;
    };
  }, []);

  //? Triggers focus on input fields automatically
  // useEffect(() => {
  //   dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
  // }, [view]);

  function navigate(next: View) {
    setView(next);
    setError("");
    setNotice("");
    setPassword("");
    setConfirmation("");
    setOtp(["", "", "", "", "", ""]);
    setGrant(null);
    setRemainingAttempts(null);
    setRetryAt(0);
  }

  function showError(cause: unknown, fallback: string) {
    setError(errorMessage(cause, fallback));
    if (cause instanceof ApiError) {
      setRemainingAttempts(cause.remainingAttempts ?? null);
      if (cause.retryAfterSeconds)
        setRetryAt(Date.now() + cause.retryAfterSeconds * 1000);
    }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setError("");
    setNotice("");
    if (view === "login" && !password.trim()) {
      setError("Password cannot be empty.");
      return;
    }
    if (view === "register" || view === "reset") {
      const invalidPassword = passwordError(password, confirmation);
      if (invalidPassword) {
        setError(invalidPassword);
        return;
      }
    }
    if (
      view === "register" &&
      (username.trim().length < 3 ||
        username.trim().length > 50 ||
        !/^[a-zA-Z0-9_ ]+$/.test(username.trim()))
    ) {
      setError(
        "Username must be 3-50 letters, numbers, underscores or spaces.",
      );
      return;
    }
    if (view === "otp" && !/^\d{6}$/.test(otp.join(""))) {
      setError("Enter the six-digit verification code.");
      otpInputs.current[0]?.focus();
      return;
    }
    if (view === "reset" && grantExpired) {
      setError("Your reset authorization has expired. Request a new code.");
      return;
    }
    if (view === "verifyAccount") {
      await resendVerification();
      return;
    }
    setBusy(true);
    try {
      if (view === "login") {
        const user = await authApi.login(email.trim(), password);
        onAuthenticated({ username: user.username, email: user.email });
        onClose();
      } else if (view === "register") {
        const result = await authApi.register(
          username.trim(),
          email.trim(),
          password,
          confirmation,
        );
        setPassword("");
        setConfirmation("");
        setView("verificationSent");
        setNotice(result.message);
      } else if (view === "email") {
        const address = email.trim().toLowerCase();
        const result = await authApi.requestPasswordReset(address);
        setEmail(address);
        setNotice(result.message);
        setResendAt(Date.now() + 150_000);
        setView("otp");
      } else if (view === "otp") {
        const result = await authApi.verifyPasswordResetOtp(
          email,
          otp.join(""),
        );
        setGrant({
          token: result.resetToken,
          expiresAt: Date.now() + result.expiresIn * 1000,
        });
        setOtp(["", "", "", "", "", ""]);
        setView("reset");
      } else if (view === "reset" && grant) {
        const result = await authApi.resetPassword(
          email,
          grant.token,
          password,
          confirmation,
        );
        setGrant(null);
        setPassword("");
        setConfirmation("");
        setNotice(
          `${result.message}${result.notificationSent ? "" : " The confirmation email could not be delivered."}`,
        );
        setView("complete");
      }
    } catch (cause) {
      if (view === "reset") {
        setGrant(null);
        setPassword("");
        setConfirmation("");
        setView("email");
        showError(cause, "Could not reset your password.");
        setNotice(
          "Request a new code before trying again; reset authorization is one-time.",
        );
      } else {
        showError(cause, "Could not complete this request.");
      }
    } finally {
      if (view === "login") setPassword("");
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (disabled) return;
    if (!email.trim()) {
      setError("Enter your email address first.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await authApi.resendVerification(email.trim());
      setNotice(result.message);
    } catch (cause) {
      showError(cause, "Could not request a verification email.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (disabled || resendSeconds > 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await authApi.resendPasswordResetOtp(email);
      setNotice(result.message);
      setOtp(["", "", "", "", "", ""]);
      setResendAt(Date.now() + 150_000);
      otpInputs.current[0]?.focus();
    } catch (cause) {
      showError(cause, "Could not resend the code.");
    } finally {
      setBusy(false);
    }
  }

  function updateOtp(index: number, value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 6 - index);
    setOtp((previous) => {
      const next = [...previous];
      if (!digits) next[index] = "";
      else
        [...digits].forEach((digit, offset) => {
          next[index + offset] = digit;
        });
      return next;
    });
    if (digits) otpInputs.current[Math.min(index + digits.length, 5)]?.focus();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) onClose();
        }
      }}
      onClick={(event) => {
        if (busy || event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#111114] p-0 text-slate-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      <div className="relative p-6 sm:p-8">
        <button
          type="button"
          aria-label="Close authentication"
          disabled={busy}
          onClick={onClose}
          className="absolute top-3 right-4 cursor-pointer p-2 text-lg text-slate-400 hover:text-white disabled:opacity-50"
        >
          <span aria-hidden="true">&times;</span>
        </button>
        {recovery && view !== "complete" && (
          <button
            type="button"
            disabled={busy}
            className={`${LINK_STYLE} mb-6`}
            onClick={() => navigate("login")}
          >
            &larr; Back to sign in
          </button>
        )}
        {view === "verifyAccount" && (
          <button
            type="button"
            disabled={busy}
            className={`${LINK_STYLE} mb-6`}
            onClick={() => navigate(verificationReturn)}
          >
            &larr; Back to{" "}
            {verificationReturn === "login" ? "sign in" : "create account"}
          </button>
        )}
        {recovery && (
          <ol
            aria-label="Password reset progress"
            className="mb-6 flex items-center justify-between gap-3 text-xs"
          >
            {["Email", "Code", "Password"].map((label, index) => (
              <li
                key={label}
                aria-current={step === index + 1 ? "step" : undefined}
                className={`flex flex-1 items-center gap-2 ${step >= index + 1 ? "text-slate-100" : "text-slate-500"}`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${step >= index + 1 ? "border-red-600 bg-red-600 text-white" : "border-white/20"}`}
                >
                  {index + 1}
                </span>
                {label}
              </li>
            ))}
          </ol>
        )}
        <h2 id={titleId} className="pr-6 text-2xl font-bold tracking-tight">
          {title}
        </h2>
        <p className="mt-2 mb-6 text-sm leading-relaxed text-slate-400">
          {view === "login"
            ? "Sign in to save and manage your watershed reports."
            : view === "register"
              ? "Create an account to keep your analysis history."
              : view === "verifyAccount"
                ? "Enter your email to request a verification link."
                : view === "verificationSent"
                  ? `Confirm the link sent to ${email}, then sign in.`
                  : view === "email"
                    ? "Enter your email to request a verification code."
                    : view === "otp"
                      ? `If your account is eligible, check ${email} for a six-digit code.`
                      : view === "reset"
                        ? "Choose a new password for your account."
                        : "You can now sign in with your new password."}
        </p>
        {error && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
          >
            {error}
          </p>
        )}
        {remainingAttempts !== null && (
          <p className="mb-4 text-sm text-slate-300">
            {remainingAttempts} login attempts remaining.
          </p>
        )}
        {retrySeconds > 0 && (
          <p role="status" className="mb-4 text-sm text-amber-300">
            Try again in {retrySeconds} seconds.
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300"
          >
            {notice}
          </p>
        )}
        {view === "complete" || view === "verificationSent" ? (
          <div className="space-y-4">
            {view === "verificationSent" && (
              <button
                type="button"
                disabled={disabled}
                className={LINK_STYLE}
                onClick={() => void resendVerification()}
              >
                Resend verification email
              </button>
            )}
            <button
              type="button"
              className={PRIMARY_STYLE}
              onClick={() => navigate("login")}
            >
              Back to sign in
            </button>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-5">
            <fieldset disabled={disabled} className="space-y-5">
              {view === "register" && (
                <AuthField
                  label="Username"
                  name="username"
                  autoComplete="off"
                  required
                  minLength={3}
                  maxLength={50}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              )}
              {(view === "login" ||
                view === "register" ||
                view === "verifyAccount" ||
                view === "email") && (
                <AuthField
                  label="Email"
                  name="email"
                  type="email"
                  autoComplete="off"
                  required
                  maxLength={254}
                  placeholder="Enter your email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setRemainingAttempts(null);
                  }}
                />
              )}
              {(view === "login" ||
                view === "register" ||
                view === "reset") && (
                <AuthField
                  label={view === "reset" ? "New password" : "Password"}
                  name="password"
                  type="password"
                  autoComplete="off"
                  required
                  minLength={view === "login" ? undefined : 8}
                  maxLength={100}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              )}
              {(view === "register" || view === "reset") && (
                <>
                  <AuthField
                    label="Confirm password"
                    name="confirmPassword"
                    type="password"
                    autoComplete="off"
                    required
                    maxLength={100}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                  <p className="text-xs leading-relaxed text-slate-400">
                    {PASSWORD_HELP}
                  </p>
                </>
              )}
              {view === "otp" && (
                <div
                  role="group"
                  aria-label="Six-digit verification code"
                  className="flex gap-2"
                >
                  {otp.map((digit, index) => (
                    <input
                      key={index}
                      ref={(element) => {
                        otpInputs.current[index] = element;
                      }}
                      aria-label={`Code digit ${index + 1}`}
                      inputMode="numeric"
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      required
                      maxLength={1}
                      pattern="[0-9]"
                      value={digit}
                      className={`${INPUT_STYLE} min-w-0 flex-1 px-0 text-center text-xl`}
                      onChange={(event) => updateOtp(index, event.target.value)}
                      onKeyDown={(event) => {
                        if (
                          event.key === "Backspace" &&
                          !otp[index] &&
                          index > 0
                        )
                          otpInputs.current[index - 1]?.focus();
                      }}
                      onPaste={(event) => {
                        event.preventDefault();
                        updateOtp(index, event.clipboardData.getData("text"));
                      }}
                    />
                  ))}
                </div>
              )}
            </fieldset>
            {view === "login" && (
              <div className="text-right">
                <button
                  type="button"
                  disabled={busy}
                  className={LINK_STYLE}
                  onClick={() => navigate("email")}
                >
                  Forgot password?
                </button>
              </div>
            )}
            {(view === "login" || view === "register") && (
              <button
                type="button"
                disabled={disabled}
                className={LINK_STYLE}
                onClick={() => {
                  setVerificationReturn(view);
                  navigate("verifyAccount");
                }}
              >
                Verify account
              </button>
            )}
            {view === "reset" && (
              <>
                <p
                  role="status"
                  className={`text-xs ${grantExpired ? "text-amber-300" : "text-slate-400"}`}
                >
                  {grantExpired
                    ? "Reset authorization expired. Request a new code."
                    : `Reset authorization expires in ${Math.max(0, Math.ceil(((grant?.expiresAt ?? now) - now) / 1000))} seconds.`}
                </p>
                {grantExpired && (
                  <button
                    type="button"
                    disabled={busy}
                    className={LINK_STYLE}
                    onClick={() => navigate("email")}
                  >
                    Request a new code
                  </button>
                )}
              </>
            )}
            <button
              type="submit"
              disabled={disabled || (view === "reset" && grantExpired)}
              className={PRIMARY_STYLE}
            >
              {busy
                ? "Please wait..."
                : view === "login"
                  ? "Sign in"
                  : view === "register"
                    ? "Create account"
                    : view === "verifyAccount"
                      ? "Send verification email"
                      : view === "email"
                        ? "Send code"
                        : view === "otp"
                          ? "Verify code"
                          : "Reset password"}
            </button>
            {view === "otp" && (
              <div className="space-y-3 text-center">
                <button
                  type="button"
                  disabled={disabled || resendSeconds > 0}
                  className={LINK_STYLE}
                  onClick={() => void resend()}
                >
                  {resendSeconds > 0
                    ? `Resend in ${resendSeconds}s`
                    : "Resend code"}
                </button>
                <p className="text-xs text-slate-500">
                  Codes last 150 seconds. An unexpired request is not replaced.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  className={LINK_STYLE}
                  onClick={() => navigate("email")}
                >
                  Use another email
                </button>
              </div>
            )}
          </form>
        )}
        {(view === "login" || view === "register") && (
          <p className="mt-6 text-center text-sm text-slate-400">
            {view === "login"
              ? "Don't have an account? "
              : "Already have an account? "}
            <button
              type="button"
              disabled={busy}
              className={LINK_STYLE}
              onClick={() => navigate(view === "login" ? "register" : "login")}
            >
              {view === "login" ? "Create account" : "Sign in"}
            </button>
          </p>
        )}
      </div>
    </dialog>
  );
}
