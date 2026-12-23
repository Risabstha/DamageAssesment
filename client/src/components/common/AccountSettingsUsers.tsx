import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { isCancel } from "axios";
import { toast } from "react-toastify";
import { ApiError, errorMessage } from "../../api/Api";
import type { User } from "../../api/Auth/UserAuthApi";
import { User as UserIcon }  from "lucide-react";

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
 <div className="fixed inset-0 z-[10000] flex items-center justify-center overflow-y-auto bg-black/40 p-4 backdrop-blur-md">
  <section
    ref={dialog}
    role="dialog"
    aria-modal="true"
    aria-labelledby="account-settings-title"
    tabIndex={-1}
    className="my-auto w-full max-w-lg rounded-lg border border-gray-200 bg-white p-6 text-[#172e3b] shadow-2xl"
  >
    <h2 id="account-settings-title" className="mb-4 text-lg font-semibold">
      Account settings
    </h2>

    <div className="mb-5 flex overflow-hidden rounded-lg bg-gray-100">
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
        className={`flex-1 px-3 py-2 font-medium transition-colors disabled:opacity-50 ${
          tab === "profile"
            ? "bg-[#0a7b71] text-white"
            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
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
        className={`flex-1 px-3 py-2 font-medium transition-colors disabled:opacity-50 ${
          tab === "password"
            ? "bg-[#0a7b71] text-white"
            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
        }`}
      >
        Change password
      </button>
    </div>

    <form onSubmit={handleSubmit} className="mt-6">
      <fieldset disabled={saving} className="space-y-5">
        {tab === "profile" ? (
          <>
            <p className="flex gap-3 break-all text-base text-[#172e3b]">
              <UserIcon size={20} />
              {account.email}
            </p>

            <label className="block">
              <p className="text-sm font-medium text-gray-700">Username</p>
              <input
                required
                minLength={3}
                maxLength={50}
                pattern="[A-Za-z0-9_ ]+"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-[#172e3b] outline-none transition focus:border-[#0a7b71] focus:ring-2 focus:ring-[#0a7b71]/20"
              />
            </label>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-gray-700">
              Changing your password signs you out on all devices.
            </p>

            {[
              {
                label: "Current password",
                value: currentPassword,
                setter: setCurrentPassword,
                autoComplete: "current-password",
              },
              {
                label: "New password",
                value: newPassword,
                setter: setNewPassword,
                autoComplete: "new-password",
              },
              {
                label: "Confirm password",
                value: confirmPassword,
                setter: setConfirmPassword,
                autoComplete: "new-password",
              },
            ].map((field) => (
              <label key={field.label} className="block">
                <p className="text-sm font-medium text-gray-700">
                  {field.label}
                </p>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete={field.autoComplete}
                  value={field.value}
                  onChange={(event) => field.setter(event.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-[#172e3b] outline-none transition focus:border-[#0a7b71] focus:ring-2 focus:ring-[#0a7b71]/20"
                />
              </label>
            ))}

            <p id="password-requirements" className="text-sm text-gray-500">
              Use uppercase and lowercase letters, a number, and no whitespace.
            </p>
          </>
        )}

        {formError && (
          <p role="alert" className="text-sm text-red-600">
            {formError}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-gray-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-gray-300 bg-white px-4 py-2 text-gray-700 transition hover:bg-gray-100"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-[#0a7b71] px-4 py-2 font-medium text-white transition hover:bg-[#0f5e55] disabled:cursor-not-allowed disabled:opacity-50"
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
