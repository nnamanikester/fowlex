"use client";

import type { OutboxOwner } from "@/lib/offline/owner";
import { backend, keepsFiles, storeName } from "@/lib/offline/store";

/**
 * A file kept on the phone with a save (a receipt photo taken with no signal): its bytes in the
 * person's store, uploaded just before its record, into `field` of the record's body.
 */
export type KeptFile = { field: string; key: string; name: string; type: string };

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

/** As a data URL, where the phone's store can't keep a blob (localStorage). */
const asDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
function fromDataUrl(url: string, type: string): Blob {
  const data = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Keeps a file on the phone for a save; the same reference is what the save carries. */
export async function keepFile(who: OutboxOwner, field: string, file: File): Promise<KeptFile> {
  const kept: KeptFile = { field, key: newKey(), name: file.name, type: file.type };
  // Its bytes, which every browser's IndexedDB keeps (older Safari couldn't keep a Blob).
  const value = keepsFiles() ? await file.arrayBuffer() : await asDataUrl(file);
  await backend().put(storeName(who), "files", `file:${kept.key}`, value);
  return kept;
}

/** The file back from the phone, ready to upload (null when it's gone). */
export async function fileOf(who: OutboxOwner, kept: KeptFile): Promise<File | null> {
  const value = await backend()
    .get<ArrayBuffer | string>(storeName(who), "files", `file:${kept.key}`)
    .catch(() => undefined);
  if (!value) return null;
  const blob = typeof value === "string" ? fromDataUrl(value, kept.type) : new Blob([value], { type: kept.type });
  return new File([blob], kept.name, { type: kept.type });
}

/** Files no longer needed (uploaded, or their save thrown away). */
export async function forgetFiles(who: OutboxOwner, kept: KeptFile[]) {
  await backend()
    .remove(
      storeName(who),
      "files",
      kept.map((k) => `file:${k.key}`),
    )
    .catch(() => undefined);
}
