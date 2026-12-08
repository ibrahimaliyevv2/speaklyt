/** Accepted audio formats. The server also checks magic bytes. */
export const AUDIO_FORMATS = [
  { ext: "mp3", mimeTypes: ["audio/mpeg", "audio/mp3"] },
  { ext: "wav", mimeTypes: ["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"] },
  { ext: "m4a", mimeTypes: ["audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac"] },
  { ext: "webm", mimeTypes: ["audio/webm", "video/webm"] },
] as const;

export type AudioExtension = (typeof AUDIO_FORMATS)[number]["ext"];
export const AUDIO_EXTENSIONS: readonly string[] = AUDIO_FORMATS.map((f) => f.ext);
export const AUDIO_ACCEPT_ATTR = [
  ...AUDIO_FORMATS.map((f) => `.${f.ext}`),
  ...AUDIO_FORMATS.flatMap((f) => f.mimeTypes),
].join(",");

/** Default when MAX_UPLOAD_SIZE is unset: 500 MB. */
export const DEFAULT_MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}

export function isAllowedAudioExtension(fileName: string): boolean {
  return AUDIO_EXTENSIONS.includes(extensionOf(fileName));
}
