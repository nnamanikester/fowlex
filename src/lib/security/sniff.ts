/**
 * What a file really is, from its first bytes, never from the name or the type the browser sent:
 * an upload that says it's a photo but is a web page (or anything else) is refused, so a file
 * Fowlex serves back can never run as a page. Null for anything it doesn't know.
 */
export type SniffedType = "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "application/pdf";

const HEIF_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];
const text = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length));

export function sniffType(bytes: Uint8Array): SniffedType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b))
    return "image/png";
  if (bytes.length >= 12 && text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && text(bytes, 4, 4) === "ftyp" && HEIF_BRANDS.includes(text(bytes, 8, 4)))
    return "image/heic";
  if (bytes.length >= 5 && text(bytes, 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/** Whether a file's bytes are the type it says it is (HEIC and HEIF are the same thing). */
export function isWhatItSays(bytes: Uint8Array, declared: string) {
  const sniffed = sniffType(bytes);
  if (!sniffed) return false;
  if (sniffed === "image/heic") return declared === "image/heic" || declared === "image/heif";
  return sniffed === declared;
}
