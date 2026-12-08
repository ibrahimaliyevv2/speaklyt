// Multipart upload with real progress (XMLHttpRequest). Text fields are
// appended BEFORE the file so the server can validate them while streaming.
import type { SummaryLanguage, TranscriptionLanguage } from "@speaklyt/shared";
import { ApiError, apiErrorFromBody } from "./client";
import type { MeetingDetailDTO } from "./types";

export interface UploadMeetingInput {
  file: File | Blob;
  /** Required for Blob without name. */
  fileName?: string;
  title: string;
  description?: string | null;
  language?: TranscriptionLanguage;
  summaryLanguage?: SummaryLanguage;
  analyze?: boolean;
  workspaceId?: string;
}

export interface UploadProgress {
  loaded: number;
  total: number;
  /** 0..1 */
  fraction: number;
}

export interface UploadMeetingOptions {
  onProgress?: (p: UploadProgress) => void;
  signal?: AbortSignal;
}

/** Thrown (as ApiError with status 0, code "INTERNAL") when aborted; check `isUploadAborted(err)`. */
export const UPLOAD_ABORTED_MESSAGE = "Upload aborted";

export function isUploadAborted(e: unknown): boolean {
  return e instanceof ApiError && e.status === 0 && e.message === UPLOAD_ABORTED_MESSAGE;
}

export function uploadMeeting(input: UploadMeetingInput, options: UploadMeetingOptions = {}): Promise<MeetingDetailDTO> {
  const { onProgress, signal } = options;
  return new Promise<MeetingDetailDTO>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError(0, "INTERNAL", UPLOAD_ABORTED_MESSAGE));
      return;
    }
    const form = new FormData();
    form.append("title", input.title);
    if (input.description) form.append("description", input.description);
    if (input.language) form.append("language", input.language);
    if (input.summaryLanguage) form.append("summaryLanguage", input.summaryLanguage);
    if (input.analyze !== undefined) form.append("analyze", input.analyze ? "true" : "false");
    if (input.workspaceId) form.append("workspaceId", input.workspaceId);
    const name = input.fileName ?? (input.file instanceof File ? input.file.name : "recording.webm");
    form.append("file", input.file, name);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/meetings");
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.responseType = "text";

    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    xhr.upload.onprogress = (e) => {
      if (!onProgress) return;
      const total = e.lengthComputable ? e.total : input.file.size;
      onProgress({ loaded: e.loaded, total, fraction: total > 0 ? Math.min(1, e.loaded / total) : 0 });
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as MeetingDetailDTO);
        } catch {
          reject(new ApiError(xhr.status, "INTERNAL", "Invalid server response"));
        }
      } else {
        reject(apiErrorFromBody(xhr.status, xhr.responseText, xhr.statusText));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new ApiError(0, "SERVICE_UNAVAILABLE", "Network error during upload"));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new ApiError(0, "INTERNAL", UPLOAD_ABORTED_MESSAGE));
    };
    xhr.send(form);
  });
}

export { exportUrl, audioUrl } from "./client";
