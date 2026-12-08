import type { AudioExtension } from "@speaklyt/shared";

/** Canonical MIME type stored for each accepted extension. */
export const CANONICAL_MIME: Record<AudioExtension, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  webm: "audio/webm",
};

/** Bytes needed for sniffing. */
export const MAGIC_BYTES_NEEDED = 12;

/** True when the first bytes match the container for `ext` (docs/ARCHITECTURE.md §6). */
export function matchesMagicBytes(ext: AudioExtension, head: Uint8Array): boolean {
  const b = head;
  switch (ext) {
    case "mp3":
      if (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return true; // "ID3"
      return b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0; // frame sync
    case "wav":
      return (
        b.length >= 12 &&
        b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
        b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45 // WAVE
      );
    case "m4a":
      return b.length >= 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70; // ftyp
    case "webm":
      return b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3; // EBML
    default:
      return false;
  }
}
