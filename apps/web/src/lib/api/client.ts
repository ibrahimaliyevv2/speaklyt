// Typed fetch wrapper for the Speaklyt REST API (docs/API.md). Safe for client
// and server components (no server-only imports).
import type { ApiErrorBody, ApiErrorCode, AnalyticsRange } from "./types";

const API_ERROR_CODES: readonly ApiErrorCode[] = [
  "VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND", "CONFLICT", "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE", "RATE_LIMITED", "INTERNAL", "SERVICE_UNAVAILABLE",
];

function codeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400: return "VALIDATION_ERROR";
    case 401: return "UNAUTHORIZED";
    case 403: return "FORBIDDEN";
    case 404: return "NOT_FOUND";
    case 409: return "CONFLICT";
    case 413: return "PAYLOAD_TOO_LARGE";
    case 415: return "UNSUPPORTED_MEDIA_TYPE";
    case 429: return "RATE_LIMITED";
    case 503: return "SERVICE_UNAVAILABLE";
    default: return "INTERNAL";
  }
}

export interface ValidationErrorDetails { fieldErrors: Record<string, string[]>; formErrors: string[] }

/** Error thrown by `apiFetch` / `uploadMeeting`. `status` 0 = network error / aborted. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** `fieldErrors` of a VALIDATION_ERROR (empty object otherwise). */
  fieldErrors(): Record<string, string[]> {
    const d = this.details as Partial<ValidationErrorDetails> | null | undefined;
    return d && typeof d === "object" && d.fieldErrors && typeof d.fieldErrors === "object" ? d.fieldErrors : {};
  }

  /** First error for one field, e.g. `err.fieldError("currentPassword") === "INVALID_PASSWORD"`. */
  fieldError(field: string): string | undefined {
    return this.fieldErrors()[field]?.[0];
  }

  formErrors(): string[] {
    const d = this.details as Partial<ValidationErrorDetails> | null | undefined;
    return d && Array.isArray(d.formErrors) ? d.formErrors : [];
  }

  /** Machine-readable `details.reason` of a CONFLICT (e.g. "EMAIL_TAKEN", "NOT_RETRYABLE"). */
  get reason(): string | undefined {
    const d = this.details as { reason?: unknown } | null | undefined;
    return d && typeof d.reason === "string" ? d.reason : undefined;
  }

  /** Seconds until retry for RATE_LIMITED. */
  get retryAfterSeconds(): number | undefined {
    const d = this.details as { retryAfterSeconds?: unknown } | null | undefined;
    return d && typeof d.retryAfterSeconds === "number" ? d.retryAfterSeconds : undefined;
  }
}

/** Alias matching the name used in docs/API.md §10. */
export { ApiError as ApiClientError };

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/** Build an ApiError from a status + (possibly non-JSON) response body text. */
export function apiErrorFromBody(status: number, bodyText: string, statusText = ""): ApiError {
  try {
    const parsed = JSON.parse(bodyText) as Partial<ApiErrorBody>;
    const err = parsed?.error;
    if (err && typeof err.message === "string") {
      const code = API_ERROR_CODES.includes(err.code as ApiErrorCode) ? (err.code as ApiErrorCode) : codeForStatus(status);
      return new ApiError(status, code, err.message, err.details);
    }
  } catch {
    // not JSON
  }
  return new ApiError(status, codeForStatus(status), statusText || `Request failed with status ${status}`);
}

export interface ApiFetchInit extends Omit<RequestInit, "body"> {
  /** Serialized as JSON when not a FormData/Blob/string. */
  body?: unknown;
  /** Query parameters; arrays repeat the key, undefined/null/"" are skipped. */
  query?: Record<string, string | number | boolean | readonly (string | number)[] | null | undefined>;
}

export function buildQuery(query: ApiFetchInit["query"]): string {
  if (!query) return "";
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      for (const v of value) sp.append(key, String(v));
    } else {
      sp.append(key, String(value));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/**
 * `apiFetch<MeetingDetailDTO>("/api/meetings/123")`. Resolves to parsed JSON
 * (or `undefined` for 204), throws `ApiError` on non-2xx or network failure.
 */
export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const { body, query, headers, ...rest } = init;
  const h = new Headers(headers);
  if (!h.has("Accept")) h.set("Accept", "application/json");
  let payload: BodyInit | undefined;
  if (body !== undefined) {
    if (
      typeof body === "string" ||
      (typeof FormData !== "undefined" && body instanceof FormData) ||
      (typeof Blob !== "undefined" && body instanceof Blob)
    ) {
      payload = body as BodyInit;
    } else {
      payload = JSON.stringify(body);
      if (!h.has("Content-Type")) h.set("Content-Type", "application/json");
    }
  }

  let res: Response;
  try {
    res = await fetch(path + buildQuery(query), {
      credentials: "same-origin",
      ...rest,
      headers: h,
      body: payload,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "SERVICE_UNAVAILABLE", e instanceof Error ? e.message : "Network error");
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw apiErrorFromBody(res.status, text, res.statusText);
  }
  if (res.status === 204 || res.status === 205) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

// ── URL helpers (for <a href>/<audio src>) ──────────────────────────────────
export type ExportFormat = "txt" | "pdf" | "json";

export function exportUrl(meetingId: string, format: ExportFormat): string {
  return `/api/meetings/${encodeURIComponent(meetingId)}/export?format=${format}`;
}

export function audioUrl(meetingId: string): string {
  return `/api/meetings/${encodeURIComponent(meetingId)}/audio`;
}

export function analyticsUrl(range: AnalyticsRange): string {
  return `/api/analytics?range=${range}`;
}
