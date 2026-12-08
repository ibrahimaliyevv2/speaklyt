/**
 * Minimal streaming multipart/form-data parser (RFC 7578). Reads a web
 * ReadableStream chunk by chunk and never buffers a file part: file bytes are
 * handed to `onFileData` as they arrive (holding back at most one delimiter's
 * length), and every callback is awaited, so disk writes apply backpressure.
 */

export class MultipartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MultipartError";
  }
}

export interface PartHeaders {
  name: string;
  filename: string | null;
  contentType: string | null;
}

export interface MultipartHandlers {
  onField(name: string, value: string): void | Promise<void>;
  onFileStart(part: PartHeaders & { filename: string }): void | Promise<void>;
  onFileData(chunk: Uint8Array): void | Promise<void>;
  onFileEnd(): void | Promise<void>;
}

export interface MultipartLimits {
  maxFieldBytes?: number;
  maxHeaderBytes?: number;
  maxParts?: number;
}

/** Boundary from a Content-Type header, or null if not multipart/form-data. */
export function getBoundary(contentType: string | null): string | null {
  if (!contentType) return null;
  const [type, ...params] = contentType.split(";");
  if (type?.trim().toLowerCase() !== "multipart/form-data") return null;
  for (const p of params) {
    const eq = p.indexOf("=");
    if (eq === -1) continue;
    const key = p.slice(0, eq).trim().toLowerCase();
    let value = p.slice(eq + 1).trim();
    if (key !== "boundary") continue;
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (value.length < 1 || value.length > 70) return null;
    return value;
  }
  return null;
}

function parseDisposition(value: string): { name: string | null; filename: string | null } {
  // form-data; name="field"; filename="a b.mp3"
  const out: { name: string | null; filename: string | null } = { name: null, filename: null };
  let filenameStar: string | null = null;
  const re = /;\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    const key = m[1]!.toLowerCase();
    const raw = m[2] !== undefined ? m[2].replace(/\\(.)/g, "$1") : (m[3] ?? "").trim();
    if (key === "name") out.name = raw;
    else if (key === "filename") out.filename = raw;
    else if (key === "filename*") {
      const mm = /^[^']*'[^']*'(.*)$/.exec(raw);
      try {
        filenameStar = decodeURIComponent(mm ? mm[1]! : raw);
      } catch {
        /* ignore */
      }
    }
  }
  if (filenameStar) out.filename = filenameStar;
  return out;
}

function parseHeaders(block: Buffer): PartHeaders {
  const lines = block.toString("utf8").split("\r\n");
  let disposition: string | null = null;
  let contentType: string | null = null;
  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "content-disposition") disposition = value;
    else if (key === "content-type") contentType = value;
  }
  if (!disposition || !/^form-data\b/i.test(disposition)) throw new MultipartError("Missing Content-Disposition");
  const { name, filename } = parseDisposition(disposition);
  if (name === null) throw new MultipartError("Part without a name");
  return { name, filename, contentType };
}

const CRLF = Buffer.from("\r\n");
const HEADER_END = Buffer.from("\r\n\r\n");

export async function parseMultipart(
  body: ReadableStream<Uint8Array>,
  boundary: string,
  handlers: MultipartHandlers,
  limits: MultipartLimits = {},
): Promise<void> {
  const maxField = limits.maxFieldBytes ?? 64 * 1024;
  const maxHeader = limits.maxHeaderBytes ?? 16 * 1024;
  const maxParts = limits.maxParts ?? 20;
  const delimiter = Buffer.from(`\r\n--${boundary}`);

  type State = "preamble" | "afterDelimiter" | "headers" | "body" | "done";
  let state = "preamble" as State;
  // Prepend CRLF so the first boundary matches the same delimiter as the rest.
  let buf: Buffer = Buffer.from(CRLF);
  let part: PartHeaders | null = null;
  let fieldChunks: Buffer[] = [];
  let fieldSize = 0;
  let parts = 0;

  const emit = async (data: Buffer) => {
    if (!part || data.length === 0) return;
    if (part.filename !== null) {
      await handlers.onFileData(data);
    } else {
      fieldSize += data.length;
      if (fieldSize > maxField) throw new MultipartError(`Field "${part.name}" too large`);
      fieldChunks.push(data);
    }
  };

  const endPart = async () => {
    if (!part) return;
    if (part.filename !== null) await handlers.onFileEnd();
    else await handlers.onField(part.name, Buffer.concat(fieldChunks).toString("utf8"));
    part = null;
    fieldChunks = [];
    fieldSize = 0;
  };

  const process = async (): Promise<void> => {
    for (;;) {
      switch (state) {
        case "preamble": {
          const idx = buf.indexOf(delimiter);
          if (idx === -1) {
            if (buf.length > maxHeader) throw new MultipartError("Missing multipart boundary");
            return;
          }
          buf = buf.subarray(idx + delimiter.length);
          state = "afterDelimiter";
          break;
        }
        case "afterDelimiter": {
          if (buf.length < 2) return;
          if (buf[0] === 0x2d && buf[1] === 0x2d) {
            state = "done";
            buf = Buffer.alloc(0);
            return;
          }
          // Tolerate transport padding (spaces/tabs) before CRLF.
          let i = 0;
          while (i < buf.length && (buf[i] === 0x20 || buf[i] === 0x09)) i++;
          if (buf.length < i + 2) return;
          if (buf[i] !== 0x0d || buf[i + 1] !== 0x0a) throw new MultipartError("Malformed multipart delimiter");
          buf = buf.subarray(i + 2);
          state = "headers";
          break;
        }
        case "headers": {
          // Part with no headers at all starts directly with CRLF.
          const idx = buf.indexOf(HEADER_END);
          if (idx === -1) {
            if (buf.length > maxHeader) throw new MultipartError("Part headers too large");
            return;
          }
          if (++parts > maxParts) throw new MultipartError("Too many parts");
          part = parseHeaders(buf.subarray(0, idx));
          buf = buf.subarray(idx + HEADER_END.length);
          if (part.filename !== null) await handlers.onFileStart(part as PartHeaders & { filename: string });
          state = "body";
          break;
        }
        case "body": {
          const idx = buf.indexOf(delimiter);
          if (idx === -1) {
            // Keep enough bytes to detect a delimiter split across chunks.
            const keep = delimiter.length - 1;
            if (buf.length > keep) {
              const out = buf.subarray(0, buf.length - keep);
              buf = Buffer.from(buf.subarray(buf.length - keep));
              await emit(out);
            }
            return;
          }
          await emit(buf.subarray(0, idx));
          buf = buf.subarray(idx + delimiter.length);
          await endPart();
          state = "afterDelimiter";
          break;
        }
        case "done":
          return;
      }
    }
  };

  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (state === "done") continue; // epilogue: drain and ignore
      buf = buf.length === 0 ? Buffer.from(value) : Buffer.concat([buf, value]);
      await process();
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  } finally {
    reader.releaseLock();
  }
  if (state !== "done") throw new MultipartError("Unexpected end of multipart body");
}
