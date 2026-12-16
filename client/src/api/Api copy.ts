import axios from "axios";

export class ApiError extends Error {
  readonly status?: number;
  readonly remainingAttempts?: number;
  readonly retryAfterSeconds?: number;
  readonly code?: string;

  constructor(
    message: string,
    status?: number,
    remainingAttempts?: number,
    retryAfterSeconds?: number,
    code?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.remainingAttempts = remainingAttempts;
    this.retryAfterSeconds = retryAfterSeconds;
    this.code = code;
  }
}

const baseURL = `${import.meta.env.VITE_BASE_URL}api`;

export const api = axios.create({
  baseURL: baseURL,
  timeout: 300000, //* 5 minutes
  withCredentials: true,
  headers: { "X-Watershed-Client": "1" },
  // headers: { "Content-Type": "application/json" },     //* the browser supplies the required boundary automatically (application/json or multipart/form-data).
  // withCredentials: true,                                //* ← browser sends the HttpOnly cookie automatically
});

/*
 ? This interceptor prevents against:
  * Axios error detection
  * Extracts backend error messages
  * Handles validation error arrays
  * Handles HTTP status codes
  * Handles non-Axios errors
 ? so api files doesn't have catch blocks for common error handling
 */
api.interceptors.response.use(undefined, (error: unknown) => {
  if (axios.isAxiosError(error)) {
    const data: unknown = error.response?.data;
    const message =
      data && typeof data === "object" && "message" in data
        ? data.message
        : undefined;
    const remainingAttempts =
      data &&
      typeof data === "object" &&
      "remainingAttempts" in data &&
      typeof data.remainingAttempts === "number" &&
      Number.isFinite(data.remainingAttempts) &&
      data.remainingAttempts >= 0
        ? data.remainingAttempts
        : undefined;
    const retryAfter =
      data &&
      typeof data === "object" &&
      "retryAfterSeconds" in data &&
      typeof data.retryAfterSeconds === "number"
        ? data.retryAfterSeconds
        : Number(error.response?.headers["retry-after"]);
    const retryAfterSeconds =
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
    const code =
      data &&
      typeof data === "object" &&
      "code" in data &&
      typeof data.code === "string"
        ? data.code
        : undefined;
    const text =
      typeof message === "string"
        ? message
        : Array.isArray(message) &&
            message.every((item) => typeof item === "string")
          ? message.join(", ")
          : error.response
            ? `Request failed (${error.response.status})`
            : error.message;
    return Promise.reject(
      new ApiError(
        text,
        error.response?.status,
        remainingAttempts,
        retryAfterSeconds,
        code,
      ),
    );
  }
  return Promise.reject(error);
});

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default api;
