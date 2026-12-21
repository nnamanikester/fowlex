/** The first bytes each kind of upload really starts with (src/lib/security/sniff.ts checks them). */
const MAGIC: Record<string, number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff, 0xe0],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/webp": [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")],
  "image/heic": [0, 0, 0, 24, ...Buffer.from("ftypheic")],
  "image/heif": [0, 0, 0, 24, ...Buffer.from("ftypmif1")],
  "application/pdf": [...Buffer.from("%PDF-1.7\n")],
};

/** A file of `type` that really is one (its magic bytes, then zeros), `size` bytes long. */
export function realFile(type: string, size = 16, name = "file") {
  const head = MAGIC[type] ?? [];
  const bytes = new Uint8Array(Math.max(size, size === 0 ? 0 : head.length));
  if (size > 0) bytes.set(head);
  return new File([bytes], name, { type });
}
