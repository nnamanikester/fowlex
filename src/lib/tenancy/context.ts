import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Which business the code running now works for. Set once per request by the auth guard (the
 * signed-in person's business), by a job or webhook for each business it handles, or by a public
 * page once it knows whose link it is. Every query on a business's records is then held to that
 * business by the data layer (see tenantGuard), so a forgotten filter can't show one business
 * another's records.
 *
 * `platform` is for the few readers that work across businesses on purpose (the admin console, a
 * job choosing which businesses to handle); everything else should be inside one business.
 */
type Store = { businessId: string | null; platform: boolean };

/** One store for the whole server, even when a build bundles this file twice (see audit context). */
const KEY = Symbol.for("fowlex.tenancy.context");
const shared = globalThis as typeof globalThis & { [KEY]?: AsyncLocalStorage<Store> };
const storage = (shared[KEY] ??= new AsyncLocalStorage<Store>());

/** Query option for a lookup that must find a record before its business is known (a pay link). */
export const ALL_BUSINESSES = { allBusinesses: true } as const;

/** A query that would reach another business's records, or that names no business at all. */
export class TenantError extends Error {
  override name = "TenantError";
}

/** Runs `fn` with room for the business, filled in by the auth guard once it knows who is signed in. */
export const withTenantContext = <T>(fn: () => Promise<T>) => storage.run({ businessId: null, platform: false }, fn);

/**
 * Runs `fn` for one business: a job's or a webhook's turn for it, a public page, a test. What `fn`
 * returns is awaited inside, so a query it hands back (`() => Model.find()`) runs for the business.
 */
export const inBusiness = async <T>(businessId: unknown, fn: () => PromiseLike<T>): Promise<T> => {
  if (businessId == null) throw new TenantError("A business is needed here.");
  return storage.run({ businessId: String(businessId), platform: false }, async () => await fn());
};

/** Runs `fn` across every business, on purpose: the admin console, a job choosing whom to handle. */
export const asPlatform = <T>(fn: () => PromiseLike<T>): Promise<T> =>
  storage.run({ businessId: null, platform: true }, async () => await fn());

/** Holds the rest of this request to `businessId` (no-op outside a context). Set once, never moved. */
export function setBusiness(businessId: unknown) {
  const store = storage.getStore();
  if (!store) return;
  const id = String(businessId);
  if (store.businessId && store.businessId !== id)
    throw new TenantError("This request already works for another business.");
  store.businessId = id;
}

/** The business the code running now works for, if one is set. */
export const currentBusiness = () => storage.getStore()?.businessId ?? null;

/** Whether the code running now works across businesses on purpose. */
export const isPlatform = () => storage.getStore()?.platform ?? false;
