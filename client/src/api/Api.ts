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
  if (axios.isCancel(error)) return Promise.reject(error);
    //! checks whether the error came from Axios.
  if (axios.isAxiosError(error)) {    
    
    //! It reads the server response and safely extracts:
    const data: unknown = error.response?.data;
    const message =                                                 //* message: what went wrong.
      data && typeof data === "object" && "message" in data
        ? data.message
        : undefined;
    const remainingAttempts =                                       //* remainingAttempts: attempts left before a lock.
      data &&
      typeof data === "object" &&
      "remainingAttempts" in data &&
      typeof data.remainingAttempts === "number" &&
      Number.isFinite(data.remainingAttempts) &&
      data.remainingAttempts >= 0
        ? data.remainingAttempts
        : undefined;
    const retryAfter =                                              //* retryAfter: how long to wait, from the response body or Retry-After header.
      data &&
      typeof data === "object" &&
      "retryAfterSeconds" in data &&
      typeof data.retryAfterSeconds === "number"
        ? data.retryAfterSeconds
        : Number(error.response?.headers["retry-after"]);
    const retryAfterSeconds =                                       //* retryAfterSeconds:  how long to wait, from the response body or Retry-After header.
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
    const code =                                                    //* code: a server-provided error code.
      data &&
      typeof data === "object" &&
      "code" in data &&
      typeof data.code === "string"
        ? data.code
        : undefined;
    const text =                                                    //* text: human-readable error message.
      typeof message === "string"
        ? message
        : Array.isArray(message) &&
            message.every((item) => typeof item === "string")
          ? message.join(", ")
          : error.response
            ? `Request failed (${error.response.status})`
            : error.message;
    return Promise.reject(                                          //* It sends the error back to the code that called the API request. That code can catch it:  try {   await api.post("/auth/login/admin", credentials); } catch (error) { ... }
      new ApiError(
        text,
        error.response?.status,
        remainingAttempts,
        retryAfterSeconds,
        code,
      ),
    );
  }

  

  return Promise.reject(error);                                     //* If it isn’t an Axios error, it passes the original error along unchanged:
});

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default api;
