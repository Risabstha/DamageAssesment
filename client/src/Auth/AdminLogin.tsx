import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { isCancel } from "axios"; //* isCancel(error) checks whether an Axios request was intentionally canceled, rather than failing because of a server or network error.
import { loginAdmin } from "../api/Auth/AdminAuth";
import { ApiError, errorMessage } from "../api/Api";
import { toast } from "react-toastify";
// import { useAdmin } from "../../utils/AdminContext";

interface LoginFormData {
  email: string;
  password: string;
}

interface InputFieldProps {
  label: string;
  type?: string;
  placeholder: string;
  id: string;
  value: string;
  name: string;
  handler?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  showToggle?: boolean;
  error?: string;
}

function InputField({
  label,
  type = "text",
  placeholder,
  id,
  value,
  name,
  handler,
  showToggle,
  error,
}: InputFieldProps) {
  const [show, setShow] = useState(false);
  const inputType = showToggle ? (show ? "text" : "password") : type;

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-[#CBD5E1]">{label}</label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={inputType}
          placeholder={placeholder}
          value={value}
          onChange={handler}
          autoComplete="off"
          className="w-full px-4 py-3 text-sm rounded-xl border border-white/20 text-[#CBD5E1] bg-black placeholder:text-gray-400 outline-none focus:border-[#CBD5E1] focus:bg-black focus:ring-1 focus:text-white/80 focus:ring-violet-100 transition-all duration-200"
        />
        {showToggle && (
          <button
            title="password toggle"
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#CBD5E1]/80 hover:text-[#CBD5E1]/60 transition-colors"
          >
            {show ? (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
                <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
                <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
                <path d="m2 2 20 20" />
              </svg>
            ) : (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
    </div>
  );
}

export default function AdminLogin() {
  const navigate = useNavigate();
  // const { refreshAdmin } = useAdmin();
  const [formData, setFormData] = useState<LoginFormData>({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState({ email: "", password: "" });
  const [loading, setLoading] = useState(false);

  const validateEmail = (email: string): string => {
    if (!email.trim()) {
      return "Email cannot be empty";
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return "Please enter a valid email address";
    }
    return "";
  };

  const validatePassword = (password: string): string => {
    if (!password.trim()) {
      return "Password cannot be empty";
    }
    // if (/\s/.test(password)) {
    //   return "Password cannot contain whitespace";
    // }
    // if (password.length < 8) {
    //   return "Password must be at least 8 characters";
    // }
    return "";
  };

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setFormData({ ...formData, email: value });
    if (errors.email) {
      setErrors({ ...errors, email: "" });
    }
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setFormData({ ...formData, password: value });
    if (errors.password) {
      setErrors({ ...errors, password: "" });
    }
  };

  const handleLoginSubmit = async (e: React.SubmitEvent) => {
    e.preventDefault();

    const emailError = validateEmail(formData.email);
    const passwordError = validatePassword(formData.password);

    //! why use them for login ( only email one shoould be used)
    if (emailError || passwordError) {
      setErrors({
        email: emailError,
        password: passwordError,
      });
      return;
    }

    setErrors({ email: "", password: "" });
    setLoading(true);
    try {
      const controller = new AbortController();
      const res = await loginAdmin(
        {
          email: formData.email,
          password: formData.password,
        },
        controller.signal,
      );

      if (res.status === 200) {
        toast.success(res.data.message || "Login successful.", {
          position: "top-right",
          autoClose: 3000,
        });

        //* login sets the auth cookie; fetch the signed profile token from /admin_info/self
        //* -> caches the raw JWT in sessionStorage and decodes it into context state
        // await refreshAdmin();

        setFormData({ email: "", password: "" });
        navigate("/admin/dashboard");
      }
    } catch (error: unknown) {
      // err = error.response?.data,  defined on AuthApi, already typed as unknown, so we need to cast it to any to access status
      const status = error instanceof ApiError ? error.status : undefined;

      if (status === 429) {
        toast.error(
          error instanceof ApiError ? error.message : "Too many login attempts. Please try again later.",
          {
            position: "top-right",
            autoClose: 5000,
          },
        );
      } else if (status === 401) {
        toast.error(error instanceof ApiError ? error.message : "Invalid email or password.", {
          position: "top-right",
          autoClose: 3000,
        });
      } else {
        // err = error.response?.data,  defined on AuthApi
        toast.error(error instanceof ApiError ? error.message : "Login failed. Please try again.", {
          position: "top-right",
          autoClose: 3000,
        });
      }
    } finally {
      setLoading(false);
      setFormData((prev) => ({ ...prev, password: "" }));
    }
  };

  return (
    <div className="min-h-screen bg-[#0F1117] flex items-center justify-center p-4">
      <div className="flex flex-col w-full max-w-md bg-[#18181B] rounded-2xl border border-[#CBD5E1]/40 shadow-xl p-8">
        <h1
          className="text-3xl font-bold text-[#F1F5F9] mb-1 tracking-tight"
          style={{ fontFamily: "'Sora', 'Georgia', serif" }}
        >
          Welcome Back, Admin
        </h1>
        <p className="text-[#CBD5E1] text-sm mb-8">
          Enter your credentials to access the admin panel
        </p>

        <form className="flex flex-col gap-5" onSubmit={handleLoginSubmit}>
          <div>
            <InputField
              label="Email"
              type="email"
              placeholder="Enter your email"
              id="email"
              name="email"
              value={formData.email}
              handler={handleEmailChange}
              error={errors.email}
            />
          </div>
          <div>
            <InputField
              label="Password"
              placeholder="Enter your password"
              id="password"
              name="password"
              showToggle
              value={formData.password}
              handler={handlePasswordChange}
              error={errors.password}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 font-serif tracking-widest rounded-xl bg-gradient-to-r from-red-600 to-red-700 text-[#F1F5F9] font-semibold text-sm hover:from-red-700 hover:to-red-600 active:scale-[0.98] transition-all duration-150 shadow-sm hover:shadow-md mt-2"
          >
            {loading ? "Signing In..." : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
