import "server-only";

import { Types } from "mongoose";

import { APPROVAL_LABELS, type ExpenseSort, PAYMENT_STATUS_LABELS } from "../rules";
import { categoryName } from "../categories";
import { listCategories } from "../categories-service";
import { connectDb } from "@/lib/db";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { BatchModel } from "@/models/batch";
import { ExpenseModel } from "@/models/expense";
import { FarmModel } from "@/models/farm";
import { SupplierModel } from "@/models/supplier";

import { type Doc, type ExpenseView, between, view } from "./views";

/**
 * The business's expenses (every farm's and the shared ones), newest first, for screens that need
 * a whole set rather than a page: `supplierId` one supplier's, `from`/`to` the days between (both
 * included), `ids` these ones. The Expenses list pages instead (`pageExpenses`).
 */
export async function listExpenses(
  businessId: string,
  { supplierId, from, to, ids }: { supplierId?: string; from?: string; to?: string; ids?: string[] } = {},
) {
  await connectDb();
  const filter = {
    businessId,
    ...(supplierId && Types.ObjectId.isValid(supplierId) && { supplierId }),
    ...between(from, to),
    ...(ids && { _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) } }),
  };
  const docs = await ExpenseModel.find(filter).sort({ date: -1, createdAt: -1 }).lean();
  return docs.map((d) => view(d as unknown as Doc));
}

/** `2026-11` → `2026-10`. */
const monthBefore = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/**
 * What the Expenses page's analytics count (`expenseInsights`): the period and the one before,
 * this month and last, and whatever is still owed, on its way or waiting for an owner whatever its
 * day. Not every expense the business ever had.
 */
export async function expensesForInsights(
  businessId: string,
  period: { from: string; to: string; previous: { from: string; to: string } },
  today: string,
) {
  await connectDb();
  const from = [period.from, period.previous.from, `${monthBefore(today.slice(0, 7))}-01`].sort()[0];
  const to = [period.to, today].sort()[1];
  const docs = await ExpenseModel.find({
    businessId,
    $or: [
      between(from, to),
      { approval: "pending" },
      { approval: { $ne: "rejected" }, paymentStatus: { $in: ["unpaid", "failed", "paying", "otp"] } },
    ],
  })
    .sort({ date: -1, createdAt: -1 })
    .lean();
  return docs.map((d) => view(d as unknown as Doc));
}

/** What the Expenses list shows: owed (not paid yet, or on its way), paid, waiting for an owner, approved. */
export const EXPENSE_SHOWS = ["owed", "paid", "waiting", "approved"] as const;
export type ExpenseShow = (typeof EXPENSE_SHOWS)[number];

export type ExpenseQuery = {
  /** Days from and to (Lagos), both included. */
  from?: string;
  to?: string;
  show?: ExpenseShow;
  /** A category key. */
  category?: string;
  /** A batch id, or "shared" for spending charged to no batch. */
  batch?: string;
  /** A farm id, or "shared" for what the whole business shares. */
  farm?: string;
  supplierId?: string;
  /** Words found in the number, description, category, payee or notes (any order, any case). */
  q?: string;
  /** A column the database orders by (`EXPENSE_SORTS`); newest first when unsaid. */
  sort?: SortAsk<ExpenseSort>;
};

/** The stored fields each sortable column (`EXPENSE_SORTS`) orders by. */
const SORT_FIELDS: Record<ExpenseSort, string | string[]> = {
  date: ["date", "createdAt"],
  number: "number",
  amount: "amountKobo",
  paidOn: "paidOn",
};
/** Newest first; `_id` last, so expenses that tie keep one order and pages never repeat or skip one. */
const NEWEST: Record<string, 1 | -1> = { date: -1, createdAt: -1, _id: -1 };

export type ExpensePage = Paged<ExpenseView> & {
  /** What every expense the filters match comes to, not only this page's. */
  amountKobo: number;
  /** The categories and batches the period's expenses use, for the list's filters. */
  used: { categories: string[]; batches: string[] };
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const oid = (id: string) => new Types.ObjectId(id);

/** The query a page of expenses is read with, ids as ObjectIds (aggregates don't cast); null when nothing can match. */
async function expenseMatch(businessId: string, f: ExpenseQuery) {
  const ids = [f.supplierId, f.batch === "shared" ? undefined : f.batch, f.farm === "shared" ? undefined : f.farm];
  if (ids.some((id) => id && !Types.ObjectId.isValid(id))) return null;
  const and: Record<string, unknown>[] = [];
  if (f.show === "owed") and.push({ paymentStatus: { $ne: "paid" } });
  if (f.show === "paid") and.push({ paymentStatus: "paid" });
  if (f.show === "waiting") and.push({ approval: "pending" });
  // Older expenses have no approval saved: they were approved.
  if (f.show === "approved") and.push({ approval: { $in: ["approved", null] } });
  if (f.category) and.push({ category: f.category });
  if (f.batch) and.push({ batchId: f.batch === "shared" ? null : oid(f.batch) });
  if (f.farm) and.push({ farmId: f.farm === "shared" ? null : oid(f.farm) });
  if (f.supplierId) and.push({ supplierId: oid(f.supplierId) });
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length) {
    // A category or supplier is found by its name, then its expenses by its key or id.
    const [categories, suppliers] = await Promise.all([
      listCategories(businessId),
      SupplierModel.find({ businessId }, { name: 1 }).lean(),
    ]);
    for (const word of words) {
      const rx = new RegExp(escapeRegex(word), "i");
      and.push({
        $or: [
          { number: rx },
          { description: rx },
          { payeeName: rx },
          { notes: rx },
          { category: { $in: categories.filter((c) => rx.test(c.name)).map((c) => c.key) } },
          { supplierId: { $in: suppliers.filter((s) => rx.test(s.name)).map((s) => s._id) } },
        ],
      });
    }
  }
  // The business at the top, where the tenant guard looks for it.
  return { businessId: oid(businessId), ...between(f.from, f.to), ...(and.length && { $and: and }) };
}

/**
 * A page of the business's expenses, newest first or in the order asked, filtered and counted in the database, with what
 * all of them come to and the period's categories and batches for the filters.
 */
export async function pageExpenses(businessId: string, f: ExpenseQuery, ask: PageAsk): Promise<ExpensePage> {
  await connectDb();
  const period = { businessId, ...between(f.from, f.to) };
  const [match, categories, batches] = await Promise.all([
    expenseMatch(businessId, f),
    ExpenseModel.distinct("category", period),
    ExpenseModel.distinct("batchId", period),
  ]);
  const used = {
    categories: (categories as string[]).sort(),
    batches: (batches as unknown[]).filter(Boolean).map(String),
  };
  if (!match) return { ...pagedOf([], 0, ask), amountKobo: 0, used };
  const [docs, total, [sum]] = await Promise.all([
    ExpenseModel.find(match)
      .sort(mongoSort(f.sort, SORT_FIELDS, NEWEST))
      .skip(skipOf(ask))
      .limit(ask.size)
      .lean(),
    ExpenseModel.countDocuments(match),
    ExpenseModel.aggregate<{ kobo: number }>([
      { $match: match },
      { $group: { _id: null, kobo: { $sum: "$amountKobo" } } },
    ]),
  ]);
  const rows = docs.map((d) => view(d as unknown as Doc));
  return { ...pagedOf(rows, total, ask), amountKobo: sum?.kobo ?? 0, used };
}

/**
 * The Expenses list as a spreadsheet's columns, the same as its table's: each expense's words
 * (category, who it was paid to, batch, farm, status) looked up once for the whole download.
 */
export async function expenseCsvColumns(businessId: string) {
  await connectDb();
  const [categories, suppliers, batches, farms] = await Promise.all([
    listCategories(businessId),
    SupplierModel.find({ businessId }, { name: 1 }).lean(),
    BatchModel.find({ businessId }, { code: 1 }).lean(),
    FarmModel.find({ businessId }, { name: 1 }).lean(),
  ]);
  const names = (docs: { _id: unknown }[], field: string) =>
    new Map(docs.map((d) => [String(d._id), String((d as Record<string, unknown>)[field] ?? "")]));
  const supplierName = names(suppliers, "name");
  const batchCode = names(batches, "code");
  const farmName = names(farms, "name");
  return {
    header: [
      "Expense",
      "Number",
      "Date",
      "Category",
      "Paid to",
      "Batch",
      "Farm",
      "Amount",
      "Status",
      "Paid on",
      "Notes",
    ],
    line: (e: ExpenseView) => [
      e.description || categoryName(categories, e.category),
      e.number,
      e.date,
      categoryName(categories, e.category),
      e.supplierId ? (supplierName.get(e.supplierId) ?? "") : e.payeeName,
      e.batchId ? (batchCode.get(e.batchId) ?? "") : "Shared",
      e.farmId ? (farmName.get(e.farmId) ?? "") : "Whole business",
      e.amountKobo / 100,
      e.approval === "approved" ? PAYMENT_STATUS_LABELS[e.paymentStatus] : APPROVAL_LABELS[e.approval],
      e.paidOn,
      e.notes,
    ],
  };
}

export async function getExpense(businessId: string, id: string) {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await ExpenseModel.findOne({ _id: id, businessId }).lean();
  return doc ? view(doc as unknown as Doc) : null;
}

/** What the farm owes each supplier (unpaid or failed), and what's on its way to them. */
export async function supplierBalances(businessId: string) {
  await connectDb();
  const rows = await ExpenseModel.aggregate<{
    _id: Types.ObjectId;
    owedKobo: number;
    sendingKobo: number;
    count: number;
  }>([
    // A rejected expense isn't owed; one waiting for approval is (the goods came).
    {
      $match: { businessId: new Types.ObjectId(businessId), supplierId: { $ne: null }, approval: { $ne: "rejected" } },
    },
    {
      $group: {
        _id: "$supplierId",
        owedKobo: { $sum: { $cond: [{ $in: ["$paymentStatus", ["unpaid", "failed"]] }, "$amountKobo", 0] } },
        sendingKobo: { $sum: { $cond: [{ $in: ["$paymentStatus", ["paying", "otp"]] }, "$amountKobo", 0] } },
        count: { $sum: 1 },
      },
    },
  ]);
  return new Map(
    rows.map((r) => [String(r._id), { owedKobo: r.owedKobo, sendingKobo: r.sendingKobo, count: r.count }]),
  );
}
