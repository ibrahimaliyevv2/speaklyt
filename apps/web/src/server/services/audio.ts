import "server-only";
import { requireMeetingAccess } from "../authz";
import { ApiError } from "../http/errors";
import { getStorage } from "../storage";

/** Parses a single `bytes=` range. Returns null when absent/unsupported (serve full), "invalid" when unsatisfiable. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return header.trim().startsWith("bytes=") && header.includes(",") ? null : "invalid";
  const [, a, b] = m;
  if (a === "" && b === "") return "invalid";
  let start: number;
  let end: number;
  if (a === "") {
    const suffix = Number(b);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return "invalid";
  return { start, end };
}

export async function getMeetingAudio(userId: string, meetingId: string, rangeHeader: string | null): Promise<Response> {
  const meeting = await requireMeetingAccess(userId, meetingId);
  if (!meeting.audioFilePath) throw new ApiError("NOT_FOUND", "Audio not available");
  const storage = getStorage();
  const stat = await storage.stat(meeting.audioFilePath);
  if (!stat) throw new ApiError("NOT_FOUND", "Audio not available");
  const size = stat.size;
  const headers: Record<string, string> = {
    "Content-Type": meeting.audioMimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(meeting.originalFileName)}`,
  };
  const range = parseRange(rangeHeader, size);
  if (range === "invalid") {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  if (range) {
    return new Response(storage.createReadStream(meeting.audioFilePath, range), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Content-Length": String(range.end - range.start + 1),
      },
    });
  }
  if (size === 0) return new Response(null, { status: 200, headers: { ...headers, "Content-Length": "0" } });
  return new Response(storage.createReadStream(meeting.audioFilePath), {
    status: 200,
    headers: { ...headers, "Content-Length": String(size) },
  });
}
