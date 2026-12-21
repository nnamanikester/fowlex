import "server-only";

import mongoose, { Types } from "mongoose";

import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { requestDeletion } from "@/lib/admin/suspension";
import { HttpError } from "@/lib/auth/guard";
import { DELETED_COLLECTIONS, KEPT_ON_DELETION } from "@/lib/billing/retention";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, pagedOf, skipOf } from "@/lib/paging";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { DataDeletionModel } from "@/models/data-deletion";
import { DATA_REQUEST_KINDS, type DataRequest, DataRequestModel } from "@/models/data-request";

/**
 * A business's requests about its data (plan step 7.9): a copy of everything it keeps on Fowlex,
 * and its data deleted. Each is recorded (DataRequest: who asked and how, who handled it, when,
 * what was done) and audited.
 */

/**
 * Kept out of the export, and why: Fowlex's own notes, deals, feature switches, support visits and
 * records of the business's requests and deletions (Fowlex's, not the business's); number counters
 * (bookkeeping); and secrets (withdrawal PINs and wallet security, hashes of no use to anyone).
 */
export const NOT_EXPORTED: readonly string[] = Object.freeze([
  "businessnotes",
  "counters",
  "datadeletions",
  "datarequests",
  "deals",
  // A download of the export itself.
  "exportjobs",
  "featureoverrides",
  "supportvisits",
  "walletsecurities",
  "withdrawalpins",
]);

/**
 * What a business gets in its export: every collection of its own records, what it paid Fowlex and
 * its wallet: everything the deletion lists name, less NOT_EXPORTED. So a model added later is a
 * decision there, and here (a test fails until each collection is exported or listed above).
 */
export const EXPORTED_COLLECTIONS: readonly string[] = Object.freeze(
  [...DELETED_COLLECTIONS, ...KEPT_ON_DELETION].filter((c) => !NOT_EXPORTED.includes(c)),
);

/** Fields never written out, wherever they appear: hashes and tokens. */
const PRIVATE = /(hash|token|secret)$/i;

/** A record as written to the file: plain JSON, with ids and dates as strings, secrets left out. */
function plain(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (!PRIVATE.test(k)) out[k] = plain(v);
    return out;
  }
  return value;
}

/**
 * Every record the business keeps on Fowlex, by collection: what its export holds. `live` leaves out
 * records people deleted (the owner's own export, which matches what the app lists).
 */
export async function businessExport(businessId: string, now = new Date(), { live = false } = {}) {
  await connectDb();
  const db = mongoose.connection.db!;
  const id = new Types.ObjectId(businessId);
  const business = await db.collection("businesses").findOne({ _id: id });
  if (!business) throw new HttpError(404, "not_found", "That business isn't here.");
  const collections: Record<string, unknown[]> = {};
  const records: Record<string, number> = {};
  for (const name of EXPORTED_COLLECTIONS) {
    const docs = await db
      .collection(name)
      .find({ businessId: id, ...(live && { deletedAt: null }) })
      .toArray();
    if (!docs.length) continue;
    collections[name] = docs.map(plain);
    records[name] = docs.length;
  }
  return {
    file: {
      exportedAt: now.toISOString(),
      about: "Everything this business keeps on Fowlex, by kind of record. Amounts are in kobo (₦1 is 100 kobo).",
      business: plain(business),
      collections,
    },
    records,
    name: String(business.name),
  };
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
function asked(input: Record<string, unknown>) {
  const requestedBy = text(input.requestedBy);
  if (requestedBy.length < 3 || requestedBy.length > 200)
    throw new HttpError(400, "invalid", "Say who asked, and how (“Ada Obi, owner, by email”).", "requestedBy");
  return { requestedBy, note: text(input.note).slice(0, 1000) };
}

/**
 * Exports a business's data for it (data.export): the file, and a record of the request. Audited
 * with who asked.
 */
export async function exportForBusiness(businessId: string, input: Record<string, unknown>) {
  if (!Types.ObjectId.isValid(businessId)) throw new HttpError(404, "not_found", "That business isn't here.");
  const { requestedBy, note } = asked(input);
  const admin = currentAdmin()!;
  const now = new Date();
  const out = await businessExport(businessId, now);
  await adminAction(
    {
      action: "data.export",
      kind: "export",
      target: { businessId, type: "data_request" },
      reason: `${requestedBy}${note ? `: ${note}` : ""}`,
      after: { records: out.records },
    },
    async (session) => {
      await DataRequestModel.create(
        [
          {
            businessId,
            businessName: out.name,
            kind: "export",
            requestedBy,
            note,
            by: admin.id,
            byName: admin.name,
            at: now,
            records: out.records,
          },
        ],
        { session },
      );
    },
  );
  return out;
}

/**
 * A business asking for its data to be deleted (data.delete): scheduled as any deletion is (30 days'
 * notice, then a second confirmation; src/lib/admin/suspension.ts), with the request recorded.
 */
export async function deletionForBusiness(businessId: string, input: Record<string, unknown>) {
  const { requestedBy, note } = asked(input);
  const reason = text(input.reason);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const scheduled = await requestDeletion(businessId, { reason, confirmName: input.confirmName });
  const admin = currentAdmin()!;
  await asPlatform(async () => {
    // Just scheduled above.
    const deletion = await DataDeletionModel.findOne({ businessId, open: true }, { _id: 1, businessName: 1 }).lean();
    await DataRequestModel.create({
      businessId,
      businessName: deletion!.businessName,
      kind: "deletion",
      requestedBy,
      note: note || reason,
      by: admin.id,
      byName: admin.name,
      at: new Date(),
      deletionId: deletion!._id,
    });
  });
  return scheduled;
}

export type DataRequestView = {
  id: string;
  businessId: string;
  businessName: string;
  kind: "export" | "deletion";
  requestedBy: string;
  note: string;
  byName: string;
  at: string;
  /** An export: how many records it held. */
  records: number | null;
  /** A deletion: where it is now. */
  deletion: { status: string; scheduledFor: string } | null;
};

/**
 * A page of the requests, newest first (`kind`: export or deletion, else both), with each
 * deletion's state now, the total, and how many of each kind there are.
 */
export async function listDataRequests({ kind = "", ...ask }: Partial<PageAsk> & { kind?: string } = {}) {
  await connectDb();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  const filter = (DATA_REQUEST_KINDS as readonly string[]).includes(kind) ? { kind: kind as DataRequest["kind"] } : {};
  return asPlatform(async () => {
    const [rows, total, exports, deletions] = await Promise.all([
      DataRequestModel.find(filter).sort({ at: -1, _id: -1 }).skip(skipOf(want)).limit(want.size).lean(),
      DataRequestModel.countDocuments(filter),
      DataRequestModel.countDocuments({ kind: "export" }),
      DataRequestModel.countDocuments({ kind: "deletion" }),
    ]);
    const views = await viewsOf(rows);
    return {
      ...pagedOf(views, total, want),
      counts: { all: exports + deletions, export: exports, deletion: deletions },
    };
  });
}

/** The requests as the console shows them: each business's name now and each deletion's state. */
async function viewsOf(rows: DataRequest[]): Promise<DataRequestView[]> {
  const deletions = new Map(
    (
      await DataDeletionModel.find(
        { _id: { $in: rows.map((r) => r.deletionId).filter(Boolean) } },
        { status: 1, scheduledFor: 1 },
      ).lean()
    ).map((d) => [String(d._id), d]),
  );
  const names = new Map(
    (
      await BusinessModel.find({ _id: { $in: rows.map((r) => r.businessId) } }, { name: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean()
    ).map((b) => [String(b._id), b.name]),
  );
  return rows.map((r) => {
    const d = r.deletionId ? deletions.get(String(r.deletionId)) : null;
    return {
      id: String(r._id),
      businessId: String(r.businessId),
      businessName: names.get(String(r.businessId)) ?? r.businessName,
      kind: r.kind,
      requestedBy: r.requestedBy,
      note: r.note,
      byName: r.byName,
      at: r.at.toISOString(),
      records: r.records ? Object.values(r.records as Record<string, number>).reduce((a, b) => a + b, 0) : null,
      deletion: d ? { status: d.status, scheduledFor: d.scheduledFor.toISOString() } : null,
    };
  });
}
