"use client";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { Choices } from "@/lib/offline/choices";
import { outboxOwner } from "@/lib/offline/outbox";
import type { OutboxOwner } from "@/lib/offline/owner";
import { backend, storeName, storesOnPhone } from "@/lib/offline/store";

/*
 * What people last saw (docs/offline.md): kept on the phone in their own store, one entry per farm,
 * part and its arguments, with when it was taken, so a part opens with no signal and says "As of
 * 09:14". Signing out clears every person's snapshots on the phone (what's waiting to send stays).
 */
export type SnapshotKey = {
  /** The farm it's of (null: the business's, or every farm in view). */
  farm?: string | null;
  /** The part ("overview.money", "choices"). */
  part: string;
  /** What it was asked with (the period, a batch's id), in any order. */
  args?: Record<string, unknown>;
};
export type Snapshot<T> = { data: T; takenAt: string };

/** At most this many kept per person and business; the oldest taken go first. What's waiting to send never does. */
export const SNAPSHOT_CAP = 300;

/** The key's arguments in one order, so the same question always finds the same snapshot. */
export function snapshotId({ farm = null, part, args = {} }: SnapshotKey) {
  const sorted = Object.keys(args)
    .sort()
    .filter((k) => args[k] !== undefined)
    .map((k) => [k, args[k]]);
  return `${farm ?? "all"}|${part}|${JSON.stringify(sorted)}`;
}

const SNAP = "snap:";

/** Keeps what was just seen, for the person signed in (dropping the oldest past the cap). */
export async function keepSnapshot<T>(
  key: SnapshotKey,
  data: T,
  { who = outboxOwner(), takenAt = new Date().toISOString() }: { who?: OutboxOwner | null; takenAt?: string } = {},
) {
  if (!who) return;
  const store = storeName(who);
  try {
    await backend().put(store, "snapshots", SNAP + snapshotId(key), { data, takenAt } satisfies Snapshot<T>);
    const all = (await backend().all<Snapshot<unknown>>(store, "snapshots")).filter((e) => e.key.startsWith(SNAP));
    if (all.length > SNAPSHOT_CAP) {
      const oldest = all
        .sort((a, b) => a.value.takenAt.localeCompare(b.value.takenAt))
        .slice(0, all.length - SNAPSHOT_CAP)
        .map((e) => e.key);
      await backend().remove(store, "snapshots", oldest);
    }
  } catch {
    // The phone's store is full or blocked: it shows from the server only.
  }
}

/** What was last seen of a part on this phone, by the person signed in (null: never). */
export async function readSnapshot<T>(key: SnapshotKey, who = outboxOwner()): Promise<Snapshot<T> | null> {
  if (!who) return null;
  const kept = await backend()
    .get<Snapshot<T>>(storeName(who), "snapshots", SNAP + snapshotId(key))
    .catch(() => undefined);
  return kept ?? null;
}

/** Signing out: every snapshot on this phone goes, whoever's; saves waiting to send stay. */
export async function forgetSnapshots() {
  const stores = await storesOnPhone().catch(() => [] as string[]);
  await Promise.all(
    stores.map((s) =>
      backend()
        .clear(s, "snapshots")
        .catch(() => undefined),
    ),
  );
}

/**
 * A read for a part that reloads on the phone (a React Query hook's `queryFn`): from the server with
 * a signal, kept as its snapshot; with none, the snapshot, marked as from the phone. Anything the
 * server refuses is thrown as usual.
 */
export async function fetchOrSnapshot<T>(url: string, key: SnapshotKey): Promise<Snapshot<T> & { fromPhone: boolean }> {
  try {
    const data = await apiRequest<T>(url, "GET");
    const takenAt = new Date().toISOString();
    void keepSnapshot(key, data, { takenAt });
    return { data, takenAt, fromPhone: false };
  } catch (e) {
    if ((e as AuthError).status !== 0) throw e;
    const kept = await readSnapshot<T>(key);
    if (!kept) throw e;
    return { ...kept, fromPhone: true };
  }
}

/** What forms choose from, for the farm in view: one snapshot per farm. */
export const choicesKey = (farm: string | null | undefined): SnapshotKey => ({ farm: farm ?? null, part: "choices" });

/**
 * Keeps what forms choose from up to date on the phone: with the daily warm-up and after every
 * save that went through. With no signal it keeps what it has.
 */
export async function refreshChoices() {
  const who = outboxOwner();
  if (!who || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  await fetchOrSnapshot<Choices>("/api/offline/choices", choicesKey(who.farmId)).catch(() => undefined);
}

/**
 * A price list changed on this phone: what forms choose from (this farm's, and every farm's) takes
 * the new prices at once, so a sale offline sells at them.
 */
export async function keepPricesOnPhone(prices: { name: string; pricing: string; priceKobo: number }[]) {
  const who = outboxOwner();
  if (!who) return;
  for (const key of new Set([who.farmId ?? null, null])) {
    const kept = await readSnapshot<Choices>(choicesKey(key));
    if (kept)
      await keepSnapshot(
        choicesKey(key),
        { ...kept.data, prices: prices.map(({ name, pricing, priceKobo }) => ({ name, pricing, priceKobo })) },
        { takenAt: kept.takenAt },
      );
  }
}
