import { AsyncLocalStorage } from "node:async_hooks";

import type { AdminRole } from "./permissions";

/** A member of Fowlex's staff, signed in to the console. */
export type AdminUser = { id: string; name: string; email: string; role: AdminRole };

/**
 * The console request running now: where it came from (for the admin audit log) and, once the
 * guard knows, who sent it. Filled in by adminRoute and requireAdmin.
 */
type Store = { admin: AdminUser | null; ip: string | null; userAgent: string | null };

/** One store for the whole server, even when a build bundles this file twice. */
const KEY = Symbol.for("fowlex.admin.context");
const shared = globalThis as typeof globalThis & { [KEY]?: AsyncLocalStorage<Store> };
const storage = (shared[KEY] ??= new AsyncLocalStorage<Store>());

/** Runs `fn` as one console request from `ip` with `userAgent`. */
export const withAdminContext = <T>(from: { ip: string | null; userAgent: string | null }, fn: () => Promise<T>) =>
  storage.run({ admin: null, ...from }, fn);

/** Records who sent this request (no-op outside one). */
export function setAdmin(admin: AdminUser) {
  const store = storage.getStore();
  if (store) store.admin = admin;
}

/** Who sent the console request running now, if known. */
export const currentAdmin = () => storage.getStore()?.admin ?? null;

/** Where the console request running now came from. */
export const requestOrigin = () => {
  const store = storage.getStore();
  return { ip: store?.ip ?? null, userAgent: store?.userAgent ?? null };
};

/** The caller's address: the first in X-Forwarded-For (set by Vercel), else X-Real-IP. */
export function ipOf(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip") || null;
}
