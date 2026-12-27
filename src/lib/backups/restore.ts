import { type mongo, Types } from "mongoose";

type Db = mongo.Db;
type Document = mongo.Document;
const ObjectId = Types.ObjectId;

/**
 * Restoring one business to a point in time without touching any other (docs/restore.md): Atlas
 * restores a snapshot (or a point in time) to a separate cluster, and `restoreBusiness` copies that
 * business's records from it into the live database. Everyone else's records are never read or
 * written. Kept free of the app's server-only modules so `yarn restore:business` can run it.
 *
 * - Each of the business's records in the copy is put back as it was then (replaced by `_id`, or
 *   inserted if it's gone). Records made since are left as they are, unless `exact` (then they're
 *   removed, so the business is exactly as it was).
 * - The business itself is put back only if it's gone or was deleted (closed); a live business
 *   keeps its own record (its plan and billing are today's).
 * - Accounts its people sign in with are added back only if missing, never overwritten.
 * - Number counters take the higher of then and now, so no invoice or batch number is ever reused.
 * - Money that really moved, and secrets, are never put back (NOT_RESTORED): Fowlex's ledger and
 *   Paystack are today's truth.
 */
export const RESTORED = Object.freeze([
  "advances",
  "assets",
  "attendances",
  "auditlogs",
  "balanceentries",
  "batches",
  "businessnotes",
  "checkedrecords",
  "contractchanges",
  "contracts",
  "contracttemplates",
  "customers",
  "dailylogs",
  "farmdays",
  "deals",
  "eggsettings",
  "employees",
  "expensecategories",
  "expenses",
  "farms",
  "featureoverrides",
  "forecastsnapshots",
  "healthevents",
  "houses",
  "incubators",
  "inventoryitems",
  "invites",
  "invoices",
  "onboardings",
  "payments",
  "payrollruns",
  "paystackaccounts",
  "recurringexpenses",
  "salesorders",
  "scenarios",
  "settings",
  "stockcounts",
  "stockmovements",
  "suppliers",
  "supportrequests",
  "users",
] as const);

/** A business's collections that are never put back, and why. */
export const NOT_RESTORED: Readonly<Record<string, string>> = Object.freeze({
  subscriptions: "Billing is today's: what it pays and when comes from the live subscription.",
  collections: "Money paid in through Paystack: settled against the live ledger, never replayed.",
  payouts: "Money sent out through Paystack: settled against the live ledger, never replayed.",
  walletsecurities: "The withdrawal bank account and approvals: an old account must never come back.",
  withdrawalpins: "Withdrawal PINs are secrets; people set them again.",
  supportvisits: "Fowlex's support visits: a record of what staff did, kept as it is.",
  counters: "Merged, not replaced: each takes the higher of then and now.",
  activitydays: "The days people opened Fowlex, for Fowlex's own insight: nothing the business keeps.",
  featureuses: "Counts of feature use for Fowlex's own insight: nothing the business keeps.",
  exportjobs: "Background exports: a download's bookkeeping, made again on asking.",
});

export type RestoreLine = {
  collection: string;
  /** In the copy, for this business. */
  then: number;
  /** In the live database now, for this business. */
  now: number;
  /** Put back: missing now, or different now. */
  restored: number;
  /** In live but not in the copy (made since): removed only with `exact`. */
  since: number;
  removed: number;
};

export type RestoreReport = {
  businessId: string;
  dryRun: boolean;
  business: "restored" | "kept" | "missing";
  accounts: number;
  counters: number;
  lines: RestoreLine[];
};

const same = (a: Document, b: Document) => JSON.stringify(a) === JSON.stringify(b);

export async function restoreBusiness({
  source,
  target,
  businessId,
  dryRun = true,
  exact = false,
}: {
  /** The restored copy (a separate cluster or database). */
  source: Db;
  /** The live database. */
  target: Db;
  businessId: string;
  dryRun?: boolean;
  exact?: boolean;
}): Promise<RestoreReport> {
  if (!ObjectId.isValid(businessId)) throw new Error(`${businessId} isn't a business id.`);
  const id = new ObjectId(businessId);
  const report: RestoreReport = { businessId, dryRun, business: "missing", accounts: 0, counters: 0, lines: [] };

  // The business itself: back only if it's gone or was deleted.
  const [then, live] = await Promise.all([
    source.collection("businesses").findOne({ _id: id }),
    target.collection("businesses").findOne({ _id: id }),
  ]);
  if (!then) throw new Error(`The copy has no business ${businessId}.`);
  const putBack = !live || live.status === "closed";
  report.business = putBack ? "restored" : "kept";
  if (putBack && !dryRun) await target.collection("businesses").replaceOne({ _id: id }, then, { upsert: true });

  for (const name of RESTORED) {
    const [old, current] = await Promise.all([
      source.collection(name).find({ businessId: id }).toArray(),
      target.collection(name).find({ businessId: id }).toArray(),
    ]);
    const now = new Map(current.map((d) => [String(d._id), d]));
    const changed = old.filter((d) => !now.has(String(d._id)) || !same(d, now.get(String(d._id))!));
    const kept = new Set(old.map((d) => String(d._id)));
    const since = current.filter((d) => !kept.has(String(d._id)));
    if (!dryRun) {
      if (changed.length)
        await target
          .collection(name)
          .bulkWrite(changed.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));
      if (exact && since.length)
        await target.collection(name).deleteMany({ businessId: id, _id: { $in: since.map((d) => d._id) } });
    }
    report.lines.push({
      collection: name,
      then: old.length,
      now: current.length,
      restored: changed.length,
      since: since.length,
      removed: exact ? since.length : 0,
    });
  }

  // The accounts its people sign in with: added back if missing, never overwritten.
  const accountIds = (
    await source
      .collection("users")
      .find({ businessId: id }, { projection: { accountId: 1 } })
      .toArray()
  )
    .map((u) => u.accountId)
    .filter(Boolean);
  for (const accountId of accountIds) {
    if (await target.collection("accounts").findOne({ _id: accountId }, { projection: { _id: 1 } })) continue;
    const account = await source.collection("accounts").findOne({ _id: accountId });
    if (!account) continue;
    report.accounts++;
    if (!dryRun) await target.collection("accounts").insertOne(account);
  }

  // Numbers: the higher of then and now, so none is used twice.
  for (const counter of await source.collection("counters").find({ businessId: id }).toArray()) {
    const current = await target.collection("counters").findOne({ businessId: id, key: counter.key });
    if (current && (current.seq ?? 0) >= (counter.seq ?? 0)) continue;
    report.counters++;
    if (!dryRun)
      await target
        .collection("counters")
        .updateOne({ businessId: id, key: counter.key }, { $max: { seq: counter.seq ?? 0 } }, { upsert: true });
  }
  return report;
}

/** The report as lines to print: what's put back, per collection. */
export function reportText(report: RestoreReport) {
  const rows = report.lines.filter((l) => l.then || l.now);
  const width = Math.max(10, ...rows.map((l) => l.collection.length));
  return [
    `${report.dryRun ? "Dry run: nothing changed." : "Restored."} Business ${report.businessId}: ${report.business}.`,
    `${"collection".padEnd(width)}   then    now  put back  made since${report.dryRun ? "" : "  removed"}`,
    ...rows.map(
      (l) =>
        `${l.collection.padEnd(width)} ${String(l.then).padStart(6)} ${String(l.now).padStart(6)} ${String(l.restored).padStart(9)} ${String(l.since).padStart(11)}${report.dryRun ? "" : String(l.removed).padStart(9)}`,
    ),
    `Accounts added back: ${report.accounts}. Number counters moved up: ${report.counters}.`,
  ].join("\n");
}
