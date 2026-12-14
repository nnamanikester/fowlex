import mongoose from "mongoose";

/**
 * What a database holds, in numbers a migration must never change: how many live records each
 * collection has, and the money in the books (invoiced, paid, spent, moved in stock). Taken before
 * and after a deploy (yarn db:snapshot), the two must agree except where a migration is meant to
 * add records (its own bookkeeping, the audit log, new businesses or accounts).
 */
export type Snapshot = {
  takenAt: string;
  counts: Record<string, number>;
  money: Record<string, number>;
};

/** Collections a migration may add to: its own record, the audit log, the records it introduces. */
export const MAY_GROW = ["migrations", "auditlogs", "businesses", "accounts"];

/** The money a migration must leave alone: field sums over live records. */
const MONEY: [name: string, collection: string, value: unknown][] = [
  ["invoiced", "invoices", "$totalKobo"],
  ["invoicesPaid", "invoices", "$paidKobo"],
  ["payments", "payments", "$amountKobo"],
  ["expenses", "expenses", "$amountKobo"],
  ["payouts", "payouts", "$amountKobo"],
  // Stock moved in and out, at its cost: what the store is worth.
  ["stockValue", "stockmovements", { $multiply: ["$quantity", { $ifNull: ["$unitCostKobo", 0] }] }],
];

export async function takeSnapshot(now = new Date()): Promise<Snapshot> {
  const db = mongoose.connection.db!;
  const counts: Record<string, number> = {};
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith("system.")) continue;
    counts[name] = await db.collection(name).countDocuments({ deletedAt: { $in: [null] } });
  }
  const money: Record<string, number> = {};
  for (const [name, collection, value] of MONEY) {
    const [row] = await db
      .collection(collection)
      .aggregate<{ total: number }>([
        { $match: { deletedAt: { $in: [null] } } },
        { $group: { _id: null, total: { $sum: value } } },
      ])
      .toArray();
    money[name] = row?.total ?? 0;
  }
  return { takenAt: now.toISOString(), counts: sorted(counts), money };
}

/**
 * Where two snapshots disagree: a collection whose live records changed in number (other than
 * those that may grow, and only by growing), or money that moved. Empty when the deploy kept
 * everything it should.
 */
export function compareSnapshots(before: Snapshot, after: Snapshot): string[] {
  const problems: string[] = [];
  for (const name of new Set([...Object.keys(before.counts), ...Object.keys(after.counts)])) {
    const was = before.counts[name] ?? 0;
    const is = after.counts[name] ?? 0;
    if (was === is) continue;
    if (MAY_GROW.includes(name) && is > was) continue;
    problems.push(`${name}: ${was} live records before, ${is} after`);
  }
  for (const name of new Set([...Object.keys(before.money), ...Object.keys(after.money)]))
    if ((before.money[name] ?? 0) !== (after.money[name] ?? 0))
      problems.push(`${name}: ${before.money[name] ?? 0} kobo before, ${after.money[name] ?? 0} after`);
  return problems;
}

const sorted = (record: Record<string, number>) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
