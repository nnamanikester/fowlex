import "server-only";

import { randomUUID } from "node:crypto";

import { get, put } from "@vercel/blob";

import { HttpError } from "@/lib/auth/guard";
import { farmsOf, wholeBusiness } from "@/lib/finance/scope";
import { isWhatItSays } from "@/lib/security/sniff";

export const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

type Kept = { bytes: Uint8Array; type: string; name: string; businessId: string };
const g = globalThis as typeof globalThis & { __fowlexUploads?: Map<string, Kept> };
/** Files kept in memory when there's no Blob store: development and the e2e suite only. */
export const localUploads = () => (g.__fowlexUploads ??= new Map());
const local = () =>
  !process.env.BLOB_READ_WRITE_TOKEN && (process.env.NODE_ENV !== "production" || process.env.UPLOADS_LOCAL === "1");

/**
 * Keeps a receipt (a photo or a PDF, up to 5 MB) privately in Vercel Blob under the business's
 * folder (its farms share receipts and contracts), and returns the app address it's served from.
 * Without a Blob store it's kept in memory in development and tests.
 */
export async function storeUpload(businessId: string, file: unknown) {
  if (!(file instanceof File) || file.size === 0)
    throw new HttpError(400, "invalid_upload", "Choose a photo or PDF.", "file");
  if (!UPLOAD_TYPES.includes(file.type))
    throw new HttpError(400, "invalid_upload", "Attach a photo (JPEG, PNG, WebP, HEIC) or a PDF.", "file");
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(400, "invalid_upload", "Keep it under 5 MB.", "file");
  // The bytes must be what the type says: a "photo" that's really a page is refused.
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWhatItSays(bytes, file.type))
    throw new HttpError(400, "invalid_upload", "That file isn't a photo or PDF it says it is. Try another.", "file");
  const name = file.name.replace(/[^\w.\- ]+/g, "").slice(-80) || "receipt";
  const id = randomUUID();
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    await put(`receipts/${businessId}/${id}`, file, { access: "private", contentType: file.type });
    return { url: `/api/uploads/${id}`, name };
  }
  if (!local()) throw new HttpError(503, "uploads_off", "Receipt uploads aren't set up yet: add the Blob store.");
  localUploads().set(id, { bytes, type: file.type, name, businessId });
  return { url: `/api/uploads/${id}`, name };
}

/**
 * A stored receipt of this business, or null when it isn't there (or is another business's).
 * Receipts kept before businesses are in their farm's folder: those of the business's farms are
 * looked in too.
 */
export async function readUpload(businessId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const kept = localUploads().get(id);
  if (kept) return kept.businessId === businessId ? { body: kept.bytes, type: kept.type, name: kept.name } : null;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const folders = [businessId, ...(await farmsOf(wholeBusiness(businessId))).map(String)];
  for (const folder of folders) {
    const blob = await get(`receipts/${folder}/${id}`, { access: "private" });
    if (blob?.statusCode === 200) return { body: blob.stream, type: blob.blob.contentType, name: "" };
  }
  return null;
}

/** What a help guide's picture may be: a screenshot or photo the browser shows as it is. */
export const HELP_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Help pictures sit in their own folder, not a business's. */
const HELP_FOLDER = "help";

/**
 * Keeps a picture for a help guide (uploaded by Fowlex's staff in the console), privately in
 * Vercel Blob under `help/`, and returns the address guides show it from (/api/help/images/<id>).
 * Without a Blob store it's kept in memory, like receipts.
 */
export async function storeHelpImage(file: unknown) {
  if (!(file instanceof File) || file.size === 0)
    throw new HttpError(400, "invalid_upload", "Choose a picture.", "file");
  if (!HELP_IMAGE_TYPES.includes(file.type))
    throw new HttpError(400, "invalid_upload", "Attach a picture (JPEG, PNG or WebP).", "file");
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(400, "invalid_upload", "Keep it under 5 MB.", "file");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWhatItSays(bytes, file.type))
    throw new HttpError(400, "invalid_upload", "That file isn't the picture it says it is. Try another.", "file");
  const id = randomUUID();
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    await put(`${HELP_FOLDER}/${id}`, file, { access: "private", contentType: file.type });
    return { url: `/api/help/images/${id}` };
  }
  if (!local()) throw new HttpError(503, "uploads_off", "Uploads aren't set up yet: add the Blob store.");
  localUploads().set(id, { bytes, type: file.type, name: "", businessId: HELP_FOLDER });
  return { url: `/api/help/images/${id}` };
}

/** A help guide's picture, or null when it isn't there. */
export async function readHelpImage(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const kept = localUploads().get(id);
  if (kept) return kept.businessId === HELP_FOLDER ? { body: kept.bytes, type: kept.type } : null;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const blob = await get(`${HELP_FOLDER}/${id}`, { access: "private" });
  return blob?.statusCode === 200 ? { body: blob.stream, type: blob.blob.contentType } : null;
}
