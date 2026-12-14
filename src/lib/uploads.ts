import "server-only";

import { randomUUID } from "node:crypto";

import { get, put } from "@vercel/blob";

import { HttpError } from "@/lib/auth/guard";
import { farmsOf, wholeBusiness } from "@/lib/finance/scope";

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
  const name = file.name.replace(/[^\w.\- ]+/g, "").slice(-80) || "receipt";
  const id = randomUUID();
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    await put(`receipts/${businessId}/${id}`, file, { access: "private", contentType: file.type });
    return { url: `/api/uploads/${id}`, name };
  }
  if (!local()) throw new HttpError(503, "uploads_off", "Receipt uploads aren't set up yet: add the Blob store.");
  localUploads().set(id, { bytes: new Uint8Array(await file.arrayBuffer()), type: file.type, name, businessId });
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
