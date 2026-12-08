import type { ApiErrorBody, ApiErrorCode } from "@/lib/api/types";

const STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,
};

const DEFAULT_MESSAGE: Record<ApiErrorCode, string> = {
  VALIDATION_ERROR: "Invalid request",
  UNAUTHORIZED: "Not signed in",
  FORBIDDEN: "Forbidden",
  NOT_FOUND: "Not found",
  CONFLICT: "Conflict",
  PAYLOAD_TOO_LARGE: "Payload too large",
  UNSUPPORTED_MEDIA_TYPE: "Unsupported media type",
  RATE_LIMITED: "Too many requests",
  INTERNAL: "Internal server error",
  SERVICE_UNAVAILABLE: "Service unavailable",
};

/** Expected failure; rendered as the API error envelope. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: unknown;
  readonly headers: Record<string, string>;

  constructor(code: ApiErrorCode, message?: string, details?: unknown, headers: Record<string, string> = {}) {
    super(message ?? DEFAULT_MESSAGE[code]);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
    this.headers = headers;
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, ...(this.details !== undefined ? { details: this.details } : {}) } };
  }
}

export const notFound = (what = "Not found") => new ApiError("NOT_FOUND", what);
export const conflict = (reason: string, message = "Conflict") => new ApiError("CONFLICT", message, { reason });

/** VALIDATION_ERROR with a single field error, e.g. `{ currentPassword: ["INVALID_PASSWORD"] }`. */
export function fieldError(field: string, code: string, message = "Invalid request"): ApiError {
  return new ApiError("VALIDATION_ERROR", message, { fieldErrors: { [field]: [code] }, formErrors: [] });
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
