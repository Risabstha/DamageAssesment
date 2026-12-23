import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { isCancel } from "axios";
import { toast } from "react-toastify";
import { ApiError, errorMessage } from "../../api/Api";
import type { User } from "../../api/Auth/UserAuthApi";

type Props = {
  account: User;
  updateProfile: (username: string) => Promise<{ message: string }>;
  updatePassword: (input: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ message: string }>;
  onProfileUpdated: (username: string) => void;
  onPasswordUpdated: () => void;
  onClose: () => void;
  tabClassName?: string;
};

export default function AccountSettings({
  account, updateProfile, updatePassword, onProfileUpdated,
  onPasswordUpdated, onClose, tabClassName = "bg-[#e72129]",
}: Props) {
  const [tab, setTab] = useState<"profile" | "password">("profile");
  const [username, setUsername] = useState(account.username);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const dialog = useRef<HTMLElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus();
    };
  }, []);

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setFormError("");
    const nextUsername = username.trim();
    if (tab === "profile" && nextUsername === account.username) {
      setFormError("Change your username before saving.");
      return;
    }
    if (tab === "password" && newPassword !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }
    setSaving(true);
    try {
      if (tab === "profile") {
        const result = await updateProfile(nextUsername);
        onProfileUpdated(nextUsername);
        toast.success(result.message);
        onClose();
      } else {
        const result = await updatePassword({
          currentPassword,
          newPassword,
          confirmPassword,
        });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        toast.success(result.message);
        onClose();
        onPasswordUpdated();
      }
    } catch (error) {
      if (!isCancel(error)) {
        const message = errorMessage(error, "Could not update your account.");
        setFormError(message);
        if (!(error instanceof ApiError)) toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center overflow-y-auto p-4 backdrop-blur-md opacity-100">
      <section
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-settings-title"
        tabIndex={-1}
        className="my-auto w-full max-w-lg rounded-lg bg-gray-900 p-6 text-white shadow-[0_0_6px_1px_rgba(255,255,255,0.35)]"
        //! This onKeyDown handler implements keyboard accessibility for a modal/dialog, specifically:
        onKeyDown={(event) => {
          if (event.key === "Escape" && !saving) onClose();
          if (event.key !== "Tab") return;
          const elements = event.currentTarget.querySelectorAll<HTMLElement>(
            "button:not(:disabled), input:not(:disabled)",
          );
          const focusable = [...elements].filter(
            (element) => !element.matches(":disabled"),
          );
          if (!focusable.length) {
            event.preventDefault();
          } else if (
            event.shiftKey &&
            (document.activeElement === focusable[0] ||
              document.activeElement === event.currentTarget)
          ) {
            event.preventDefault();
            focusable[focusable.length - 1].focus();
          } else if (
            !event.shiftKey &&
            document.activeElement === focusable[focusable.length - 1]
          ) {
            event.preventDefault();
            focusable[0].focus();
          }
        }}
      >
        <h2 id="account-settings-title" className="mb-4 text-lg font-semibold">
          Account settings
        </h2>
        <div
          className="mb-5 flex overflow-hidden rounded-lg"
          role="group"
          aria-label="Account options"
        >
          <button
            type="button"
            aria-pressed={tab === "profile"}
            disabled={saving}
            onClick={() => {
              setTab("profile");
              setFormError("");
              setCurrentPassword("");
              setNewPassword("");
              setConfirmPassword("");
            }}
            className={`flex-1 px-3 py-2 disabled:opacity-50 ${
              tab === "profile" ? tabClassName : "bg-gray-700"
            }`}
          >
            Update profile
          </button>

          <button
            type="button"
            aria-pressed={tab === "password"}
            disabled={saving}
            onClick={() => {
              setTab("password");
              setFormError("");
            }}
            className={`flex-1 px-3 py-2 disabled:opacity-50 ${
              tab === "password" ? tabClassName : "bg-gray-700"
            }`}
          >
            Change password
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-8">
          <fieldset disabled={saving} className="space-y-6">
            {tab === "profile" ? (
              <>
                <p className="break-all text-base flex gap-3 text-white ">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="lucide lucide-user preview-icon"
                  >
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  {account.email}
                </p>
                <label className="block">
                  <p className="text-sm text-gray-300">Username</p>
                  <input
                    required
                    minLength={3}
                    maxLength={50}
                    pattern="[A-Za-z0-9_ ]+"
                    autoComplete="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                  />
                </label>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-gray-300">
                  Changing your password signs you out on all devices.
                </p>
                <label className="block">
                  <p className="text-sm text-gray-300">Current password</p>
                  <input
                    type="password"
                    required
                    maxLength={128}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                  />
                </label>
                <label className="block">
                  <p className="text-sm text-gray-300">New password</p>
                  <input
                    type="password"
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    aria-describedby="password-requirements"
                    className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                  />
                </label>
                
                <label className="block">
                  <p className="text-sm text-gray-300">Confirm password</p>
                  <input
                    type="password"
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2"
                  />
                </label>

                <p id="password-requirements" className="text-sm text-red-400"> {/* 8-128 characters */}
                  Use uppercase and lowercase letters, a
                  number, and no whitespace.
                </p>
              </>
            )}
            {formError && (
              <p role="alert" className="text-sm text-red-400">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded bg-gray-700 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[#01ab6e] hover:bg-[#01ab6e]/90 px-4 py-2 disabled:opacity-50"
              >
                {saving
                  ? "Saving..."
                  : tab === "profile"
                    ? "Save profile"
                    : "Update password"}
              </button>
            </div>
          </fieldset>
        </form>
      </section>
    </div>
  );
}
