import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

/**
 * Where a change came from: a signed-in person, a customer on a public page (the order link or a
 * pay link), Paystack telling Fowlex something, a scheduled job, or Fowlex itself.
 */
export const ORIGINS = ["person", "customer", "paystack", "schedule", "system"] as const;
export type Origin = (typeof ORIGINS)[number];

/** Who is making a change, for the audit log. `id` is a user's; customers and jobs have none. */
export type Actor = { id: string | null; name: string; origin?: Origin };

/** Paystack, telling Fowlex a payment or transfer happened. */
export const PAYSTACK: Actor = { id: null, name: "Paystack", origin: "paystack" };
/** Fowlex's own daily and monthly jobs (repeating expenses, reminders, the balance). */
export const SCHEDULE: Actor = { id: null, name: "Fowlex (scheduled)", origin: "schedule" };
/** A data migration run at deploy time (yarn db:migrate). */
export const MIGRATION: Actor = { id: null, name: "Fowlex (migration)", origin: "system" };

/**
 * One operation: everything a request or job changes shares its `opId`, so the log can show "Ada
 * bought 20 bags of feed" once, not the expense, the stock line and the item as three things.
 */
type Store = { actor: Actor | null; opId: string };
/**
 * One store for the whole server. A production build can bundle this file more than once (the
 * route's copy and the models' copy); each copy making its own store would leave the models unable
 * to see who the route said was acting, and log people's changes as "System". Kept on globalThis
 * under a shared key, every copy uses the same one.
 */
const KEY = Symbol.for("fowlex.audit.context");
const shared = globalThis as typeof globalThis & { [KEY]?: AsyncLocalStorage<Store> };
const storage = (shared[KEY] ??= new AsyncLocalStorage<Store>());

/**
 * Runs `fn` as one operation, with room for an actor filled in by the auth guard once it knows who
 * is signed in. Every API route runs inside one (apiRoute), so model writes deep inside a service
 * know who made them, and which request.
 */
export const withAuditContext = <T>(fn: () => Promise<T>) => storage.run({ actor: null, opId: randomUUID() }, fn);

/** Runs `fn` as `actor`, one operation: for jobs, webhooks, scripts and tests. */
export const runAs = <T>(actor: Actor | null, fn: () => Promise<T>) => storage.run({ actor, opId: randomUUID() }, fn);

/** Records who is acting for the rest of this request (no-op outside a context). */
export function setActor(actor: Actor) {
  const store = storage.getStore();
  if (store) store.actor = actor;
}

/** Who is making the current change; null for Fowlex itself (sign-in bookkeeping, accepted invites). */
export const currentActor = () => storage.getStore()?.actor ?? null;

/** The current operation's id; null outside one (each write then stands alone). */
export const currentOp = () => storage.getStore()?.opId ?? null;
