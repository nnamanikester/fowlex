import "server-only";

import { Types } from "mongoose";

import {
  type Approval,
  CATEGORY_FOR_ITEM,
  describeLines,
  type ExpenseCategory,
  type ExpenseInput,
  expenseTotal,
  type PaymentStatus,
  validateExpense,
} from "./rules";
import { checkAssetFromExpense, createAssetFromExpense } from "@/lib/assets/service";
import { assertCategory } from "./categories-service";
import { repeatMonthly } from "@/lib/recurring/service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { can } from "@/lib/auth/permissions";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { approvalNeeded, expenseDecided } from "@/lib/emails/templates";
import { readSettings } from "@/lib/settings/service";
import { UserModel } from "@/models/user";
import { type Category, type ItemInput, nameKey, tidyName } from "@/lib/inventory/rules";
import { AssetModel } from "@/models/asset";
import { BatchModel } from "@/models/batch";
import { nextSequence } from "@/models/counter";
import { ExpenseModel } from "@/models/expense";
import { FarmModel } from "@/models/farm";
import { InventoryItemModel } from "@/models/inventory-item";
import { PayoutModel } from "@/models/payout";
import { emailPayslip } from "@/lib/payroll/payslips";
import { StockMovementModel } from "@/models/stock-movement";
import { SupplierModel } from "@/models/supplier";
import { createRecipient, resolveAccount } from "@/lib/paystack/banks";
import type { BankAccount } from "@/lib/suppliers/rules";
import { createSupplier } from "@/lib/suppliers/service";

export type ExpenseView = Omit<ExpenseInput, "amountKobo"> & {
  id: string;
  /** The farm it's charged to; null when the whole business shares it. */
  farmId: string | null;
  version: number;
  number: string;
  amountKobo: number;
  paymentStatus: PaymentStatus;
  paidOn: string | null;
  /** Only approved expenses count; a rejected one carries the owner's reason. */
  approval: Approval;
  approvalNote: string;
  /** Fowlex recorded it itself (a Paystack fee): it changes with its transfer, not by hand. */
  automatic: boolean;
  /** A batch's chicks: its cost and hatchery change with the batch, not here. */
  fromBatch: boolean;
  /** Bought for a health record: its cost changes there. */
  fromHealth: boolean;
  /** Equipment: counted as depreciation over its life. */
  capital: boolean;
  /** What the business paid Fowlex: its category, farm and notes change here; it stays on record. */
  fromSubscription: boolean;
  createdAt: string;
};

type Doc = {
  _id: unknown;
  __v?: number;
  farmId?: unknown;
  number: string;
  date: string;
  category: string;
  description?: string;
  supplierId?: unknown;
  payeeName?: string;
  payeeBank?: { bankCode: string; bankName?: string; accountNumber: string; accountName: string } | null;
  batchId?: unknown;
  hatchery?: boolean;
  lines?: { itemId: unknown; quantity: number; unitCostKobo: number }[];
  deliveryKobo?: number;
  amountKobo: number;
  method: ExpenseInput["method"];
  paymentStatus: PaymentStatus;
  paidOn?: string | null;
  approval?: Approval;
  approvalNote?: string;
  notes?: string;
  receipt?: { url: string; name?: string } | null;
  source?: { kind?: string | null };
  capital?: boolean;
  createdAt?: Date;
};
const view = (e: Doc): ExpenseView => ({
  id: String(e._id),
  version: e.__v ?? 0,
  number: e.number,
  date: e.date,
  category: e.category,
  description: e.description ?? "",
  supplierId: e.supplierId ? String(e.supplierId) : null,
  payeeName: e.payeeName ?? "",
  payeeBank: e.payeeBank
    ? {
        bankCode: e.payeeBank.bankCode,
        bankName: e.payeeBank.bankName ?? "",
        accountNumber: e.payeeBank.accountNumber,
        accountName: e.payeeBank.accountName,
      }
    : null,
  batchId: e.batchId ? String(e.batchId) : null,
  farmId: e.farmId ? String(e.farmId) : null,
  hatchery: e.hatchery ?? false,
  lines: (e.lines ?? []).map((l) => ({ itemId: String(l.itemId), quantity: l.quantity, unitCostKobo: l.unitCostKobo })),
  deliveryKobo: e.deliveryKobo ?? 0,
  amountKobo: e.amountKobo,
  method: e.method,
  paymentStatus: e.paymentStatus,
  paidOn: e.paidOn ?? null,
  approval: e.approval ?? "approved",
  approvalNote: e.approvalNote ?? "",
  notes: e.notes ?? "",
  receipt: e.receipt ? { url: e.receipt.url, name: e.receipt.name ?? "" } : null,
  automatic: e.source?.kind === "payout-fee",
  fromBatch: e.source?.kind === "batch",
  fromHealth: e.source?.kind === "health",
  capital: e.capital ?? false,
  fromSubscription: e.source?.kind === "subscription",
  createdAt: (e.createdAt ?? new Date(0)).toISOString(),
});

/** The business's expenses (every farm's and the shared ones), newest first; `supplierId` narrows them to one supplier. */
export async function listExpenses(businessId: string, { supplierId }: { supplierId?: string } = {}) {
  await connectDb();
  const filter = { businessId, ...(supplierId && Types.ObjectId.isValid(supplierId) && { supplierId }) };
  const docs = await ExpenseModel.find(filter).sort({ date: -1, createdAt: -1 }).lean();
  return docs.map((d) => view(d as unknown as Doc));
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

function clean(input: Record<string, unknown>, today: string) {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : (v ?? ""));
  const id = (v: unknown) => (v === "" || v === undefined ? null : v);
  const lines = Array.isArray(input.lines)
    ? input.lines.map((l: Record<string, unknown>) => ({
        itemId: l?.newItem ? "" : l?.itemId,
        quantity: l?.quantity,
        unitCostKobo: l?.unitCostKobo,
        ...(l?.newItem && typeof l.newItem === "object"
          ? { newItem: { reorderLevel: null, notes: "", ...(l.newItem as object) } }
          : {}),
      }))
    : input.lines;
  const values = {
    date: input.date === undefined || input.date === "" ? today : input.date,
    category: input.category ?? (Array.isArray(lines) && lines.length ? "other" : undefined),
    description: text(input.description),
    supplierId: id(input.supplierId),
    payeeName: text(input.payeeName),
    // A saved supplier's account wins; a bank account typed in is for paying someone who isn't one.
    payeeBank: input.supplierId ? null : (input.payeeBank ?? null),
    batchId: id(input.batchId),
    // Charged to a batch, it's that batch's; otherwise it can be the hatchery's.
    hatchery: input.hatchery === true && !id(input.batchId),
    lines: lines ?? [],
    deliveryKobo: input.deliveryKobo === "" || input.deliveryKobo === undefined ? 0 : input.deliveryKobo,
    amountKobo: input.amountKobo === "" || input.amountKobo === undefined ? 0 : input.amountKobo,
    method: input.method,
    notes: text(input.notes),
    receipt: input.receipt ?? null,
  } as Record<keyof ExpenseInput, unknown>;
  const errors = validateExpense(values, { today });
  const [field] = Object.keys(errors);
  if (field) throw new HttpError(400, "invalid_expense", errors[field as keyof typeof errors]!, field);
  const receipt = values.receipt as ExpenseInput["receipt"];
  if (
    receipt !== null &&
    (typeof receipt !== "object" ||
      typeof receipt.url !== "string" ||
      !/^(https:\/\/|\/api\/uploads\/)/.test(receipt.url))
  )
    throw new HttpError(400, "invalid_expense", "Attach the receipt again.", "receipt");
  return values as unknown as ExpenseInput;
}

/** Checks a purchase's items are on the farm and its supplier and batch in the business; fills the category and description. */
type NewItem = ItemInput & { _id: Types.ObjectId; nameKey: string };

async function resolve(actor: CurrentUser, values: ExpenseInput, created: NewItem[] = []) {
  const { farmId, businessId } = actor;
  // Something new bought: the farm's item of that name if there is one, else one made with the purchase.
  for (const l of values.lines) {
    if (!l.newItem) continue;
    const name = tidyName(l.newItem.name);
    const existing = await InventoryItemModel.findOne({ farmId, nameKey: nameKey(name) }, { _id: 1 }).lean();
    if (existing) l.itemId = String(existing._id);
    else {
      const twin = created.find((c) => c.nameKey === nameKey(name));
      const _id = twin?._id ?? new Types.ObjectId();
      if (!twin)
        created.push({
          _id,
          ...l.newItem,
          name,
          nameKey: nameKey(name),
          unitKg: l.newItem.unitKg ?? null,
          reorderLevel: l.newItem.reorderLevel ?? null,
          notes: l.newItem.notes ?? "",
        });
      l.itemId = String(_id);
    }
    delete l.newItem;
  }
  const items = values.lines.length
    ? await InventoryItemModel.find({
        farmId,
        _id: { $in: values.lines.map((l) => (Types.ObjectId.isValid(l.itemId) ? l.itemId : null)) },
      }).lean()
    : [];
  const byId = new Map(
    [...items, ...created].map((i) => [
      String(i._id),
      { name: i.name, unit: i.unit, category: i.category as Category },
    ]),
  );
  values.lines.forEach((l, i) => {
    if (!byId.has(l.itemId))
      throw new HttpError(400, "invalid_expense", "Choose an item from your stock.", `lines.${i}`);
  });
  if (values.lines.length) {
    // The category of what cost most; the description lists what was bought.
    const spend = new Map<ExpenseCategory, number>();
    for (const l of values.lines) {
      const c = CATEGORY_FOR_ITEM[byId.get(l.itemId)!.category];
      spend.set(c, (spend.get(c) ?? 0) + l.quantity * l.unitCostKobo);
    }
    values.category = [...spend].sort((a, b) => b[1] - a[1])[0][0];
    values.description = values.description || describeLines(values.lines, byId);
    values.amountKobo = expenseTotal(values);
  }
  const supplier =
    values.supplierId === null
      ? null
      : Types.ObjectId.isValid(values.supplierId)
        ? await SupplierModel.findOne({ _id: values.supplierId, businessId }).lean()
        : null;
  if (values.supplierId !== null && !supplier)
    throw new HttpError(400, "invalid_expense", "Choose a supplier on the farm.", "supplierId");
  let batch = null;
  if (values.batchId !== null) {
    batch = Types.ObjectId.isValid(values.batchId)
      ? await BatchModel.findOne({ _id: values.batchId, businessId }).lean()
      : null;
    if (!batch) throw new HttpError(400, "invalid_expense", "Choose a batch on the farm.", "batchId");
    if (batch.status === "closed")
      throw new HttpError(409, "closed", `${batch.code} is closed, so new costs can't be charged to it.`, "batchId");
  }
  return { supplier, batch };
}

/**
 * Records money spent or owed. A purchase's lines raise stock (at what they cost) in the same
 * transaction: both are saved, or neither. `method` says how it was paid: cash, a transfer outside
 * Fowlex or POS (paid), "later" (owed), or "paystack" (owed until the transfer, sent next by an
 * owner, lands). A resent request (`requestId`) returns the one already saved.
 */
export async function createExpense(
  actor: CurrentUser,
  input: Record<string, unknown>,
  { requestId }: { requestId?: string } = {},
  today = lagosToday(),
): Promise<{ expense: ExpenseView; created: boolean }> {
  await connectDb();
  const rid = typeof requestId === "string" && /^[\w-]{8,64}$/.test(requestId) ? requestId : null;
  const sent = async () =>
    rid ? await ExpenseModel.findOne({ businessId: actor.businessId, clientRequestId: rid }).lean() : null;
  const earlier = await sent();
  if (earlier) return { expense: view(earlier as unknown as Doc), created: false };

  const values = clean(input, today);
  if (values.method === "paystack" && !can(actor.role, "payout.send"))
    throw new HttpError(
      403,
      "forbidden",
      "Only the owners send money. Save it as not paid yet, and an owner can pay it.",
      "method",
    );
  if (!values.lines.length) await assertCategory(actor.businessId, values.category);
  const newItems: NewItem[] = [];
  const resolved = await resolve(actor, values, newItems);
  let supplier = resolved.supplier;
  // Paying someone who isn't a saved supplier: their account is checked with the bank here, and
  // kept as a supplier only when asked.
  let payeeBank: (BankAccount & { recipientCode: string | null }) | null = null;
  if (values.payeeBank && !supplier) {
    if (input.saveSupplier === true) {
      supplier = await SupplierModel.findById(
        (
          await createSupplier(actor, {
            name: values.payeeName || "",
            bank: values.payeeBank,
          }).catch((error: HttpError) => {
            throw new HttpError(
              error.status,
              error.code,
              error.message,
              error.field === "name" ? "payeeName" : "payeeBank",
            );
          })
        ).id,
      ).lean();
      values.supplierId = String(supplier!._id);
      values.payeeName = "";
    } else {
      const account = await resolveAccount(values.payeeBank.accountNumber, values.payeeBank.bankCode).catch(
        (error: HttpError) => {
          throw new HttpError(error.status, error.code, error.message, "payeeBank");
        },
      );
      const recipientCode = await createRecipient(account).catch((error: HttpError) => {
        if (error.status === 503) return null;
        throw new HttpError(400, error.code, error.message, "payeeBank");
      });
      payeeBank = { ...account, recipientCode };
      values.payeeName = values.payeeName || account.accountName;
    }
  }
  // Paying through Paystack is online payments; a monthly repeat is recurring expenses.
  if (values.method === "paystack") await requireFeature("online_payments", actor.businessId);
  if (input.repeat === true) await requireFeature("recurring", actor.businessId);
  if (values.method === "paystack" && !supplier?.bank && !payeeBank)
    throw new HttpError(
      400,
      "no_bank",
      supplier
        ? `Add ${supplier.name}'s bank account to pay them through Paystack.`
        : "Enter the bank account to pay through Paystack.",
      supplier ? "supplierId" : "payeeBank",
    );

  // Equipment bought outright (not stock) can be tracked as an asset, depreciated over its life.
  const asset =
    input.asset && !values.lines.length && values.category === "equipment"
      ? checkAssetFromExpense(input.asset, values, today)
      : null;
  const paid = ["cash", "transfer", "pos"].includes(values.method);
  // Above the approval limit, a manager's spending waits for an owner before it counts.
  const limit = (await readSettings(actor.businessId)).expenseApprovalLimitKobo;
  const pending = !can(actor.role, "expense.approve") && values.amountKobo > limit;
  try {
    const doc = await withTransaction(async (session) => {
      const year = values.date.slice(0, 4);
      const seq = await nextSequence(actor.businessId, `expense:${year}`, session);
      if (newItems.length)
        await InventoryItemModel.create(
          newItems.map((i) => ({ ...i, farmId: actor.farmId, createdBy: actor.id })),
          { session, ordered: true },
        );
      const [expense] = await ExpenseModel.create(
        [
          {
            ...values,
            payeeBank,
            number: `EXP-${year}-${String(seq).padStart(4, "0")}`,
            paymentStatus: paid ? "paid" : "unpaid",
            approval: pending ? "pending" : "approved",
            paidOn: paid ? values.date : null,
            capital: !!asset,
            // A batch's cost is on its farm; anything else on the farm it was recorded on.
            farmId: resolved.batch?.farmId ?? actor.farmId,
            businessId: actor.businessId,
            createdBy: actor.id,
            clientRequestId: rid,
          },
        ],
        { session },
      );
      if (values.lines.length)
        await StockMovementModel.create(
          values.lines.map((l) => ({
            farmId: actor.farmId,
            createdBy: actor.id,
            itemId: l.itemId,
            type: "purchase",
            date: values.date,
            quantity: l.quantity,
            unitCostKobo: l.unitCostKobo,
            batchId: values.batchId,
            source: { kind: "purchase", id: expense._id },
          })),
          { session, ordered: true },
        );
      if (asset) await createAssetFromExpense(session, actor, asset, expense._id, expense.farmId);
      // Rent, security, internet: made again each month from now on.
      if (input.repeat === true && !values.lines.length) await repeatMonthly(session, actor, expense);
      return expense;
    });
    const expense = view(doc.toObject() as unknown as Doc);
    if (pending) await askOwners(actor, expense).catch(() => undefined);
    return { expense, created: true };
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      const again = await sent();
      if (again) return { expense: view(again as unknown as Doc), created: false };
    }
    throw error;
  }
}

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await ExpenseModel.findOne({ _id: id, businessId: actor.businessId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That expense doesn't exist any more.");
  return doc;
}

/**
 * Changes what doesn't move money or stock: notes, the receipt, the batch it's charged to and the
 * payee's name. Anything else is deleted and recorded again.
 */
export async function updateExpense(actor: CurrentUser, id: string, input: Record<string, unknown>, version: unknown) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v)
    throw new HttpError(409, "stale", "Someone changed this expense while you were editing. Open it again.");
  if (doc.source?.kind === "payout-fee")
    throw new HttpError(409, "automatic", "Fowlex keeps this one in step with its transfer.");
  const current = view(doc.toObject() as unknown as Doc);
  const values = clean(
    { ...current, ...pick(input, ["notes", "receipt", "batchId", "hatchery", "payeeName"]), date: current.date },
    "9999-12-31",
  );
  const moved =
    values.batchId !== current.batchId
      ? (await resolve(actor, { ...values, lines: [], supplierId: null })).batch
      : null;
  // What the business paid Fowlex: its category and the farm it's charged to (or shared) change too.
  if (doc.source?.kind === "subscription") {
    if ("category" in input && input.category !== doc.category)
      doc.set({ category: (await assertCategory(actor.businessId, input.category)).key });
    if ("farmId" in input) doc.set({ farmId: await businessFarm(actor.businessId, input.farmId) });
  }
  doc.set({
    ...(moved && { farmId: moved.farmId }),
    notes: values.notes,
    receipt: values.receipt,
    batchId: values.batchId,
    hatchery: values.hatchery,
    payeeName: values.payeeName,
  });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError")
      throw new HttpError(409, "stale", "Someone changed this expense while you were editing. Open it again.");
    throw error;
  }
  return view(doc.toObject() as unknown as Doc);
}

/** A farm of the business to charge an expense to, or null to share it across them all. */
async function businessFarm(businessId: string, farmId: unknown) {
  if (farmId == null || farmId === "") return null;
  const farm = Types.ObjectId.isValid(String(farmId))
    ? await FarmModel.findOne({ _id: String(farmId), businessId }, { _id: 1 }).lean()
    : null;
  if (!farm) throw new HttpError(400, "invalid_expense", "Choose one of your farms, or all of them.", "farmId");
  return farm._id;
}

const pick = (o: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

/** Records that an owed expense was paid outside Fowlex (cash, a bank transfer, POS). */
export async function markPaid(actor: CurrentUser, id: string, input: Record<string, unknown>, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.paymentStatus === "paid") throw new HttpError(409, "paid", `${doc.number} is already paid.`);
  if (doc.paymentStatus === "paying" || doc.paymentStatus === "otp")
    throw new HttpError(409, "paying", "A Paystack transfer for this is on its way. Wait for it to land or fail.");
  if (doc.approval === "rejected")
    throw new HttpError(409, "rejected", `${doc.number} was rejected, so it isn't owed.`);
  const method = input.method;
  if (method !== "cash" && method !== "transfer" && method !== "pos")
    throw new HttpError(400, "invalid_expense", "Choose how it was paid.", "method");
  const paidOn = input.paidOn === undefined || input.paidOn === "" ? today : input.paidOn;
  if (typeof paidOn !== "string" || !isISODate(paidOn) || paidOn > today || paidOn < doc.date)
    throw new HttpError(
      400,
      "invalid_expense",
      "Choose the day it was paid, from the expense's day to today.",
      "paidOn",
    );
  doc.set({ method, paymentStatus: "paid", paidOn });
  await doc.save();
  // Someone's pay, paid in cash: their payslip goes to them.
  if (doc.source?.kind === "payslip")
    await emailPayslip(String(doc._id)).catch((error) => console.error("[payslip email]", error));
  return view(doc.toObject() as unknown as Doc);
}

/**
 * Removes an expense and the stock it brought in (kept, hidden and audited). Not one paid, or
 * being paid, through Paystack: that money has moved.
 */
export async function deleteExpense(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.source?.kind === "payout-fee")
    throw new HttpError(409, "automatic", "Fowlex keeps this one in step with its transfer.");
  if (doc.source?.kind === "batch")
    throw new HttpError(409, "from_batch", "These are a batch's chicks: change or delete the batch instead.");
  if (doc.source?.kind === "health")
    throw new HttpError(409, "from_health", "This came from a health record: change or delete it there.");
  if (doc.source?.kind === "advance")
    throw new HttpError(409, "from_advance", "This is a salary advance: remove it on the person's page in People.");
  if (doc.source?.kind === "payslip")
    throw new HttpError(409, "from_payroll", "This is someone's pay: it comes and goes with its payroll run.");
  if (doc.source?.kind === "subscription")
    throw new HttpError(409, "from_subscription", "This is what you paid Fowlex, so it stays on record.");
  if (await PayoutModel.exists({ expenseId: doc._id, status: { $in: ["pending", "otp", "success"] } }))
    throw new HttpError(409, "has_payout", "Money for this went through Paystack, so it stays on record.");
  await withTransaction(async (session) => {
    doc.$session(session);
    await doc.softDelete();
    const movements = await StockMovementModel.find({ "source.kind": "purchase", "source.id": doc._id }).session(
      session,
    );
    for (const m of movements) await m.softDelete();
    const assets = await AssetModel.find({ expenseId: doc._id }).session(session);
    for (const a of assets) await a.softDelete();
  });
}

/** Tells the owners an expense is waiting for their approval. */
async function askOwners(actor: CurrentUser, expense: ExpenseView) {
  const owners = await UserModel.find(
    { businessId: actor.businessId, role: "owner", status: "active" },
    { email: 1, name: 1 },
  ).lean();
  for (const owner of owners)
    await sendTemplate(
      actor.businessId,
      owner.email,
      approvalNeeded({
        owner: owner.name,
        actor: actor.name,
        number: expense.number,
        description: expense.description,
        amountKobo: expense.amountKobo,
        link: `${appOrigin()}/expenses?open=${expense.id}`,
      }),
    );
}

/** An owner approves an expense waiting for approval: it counts from now. */
export async function approveExpense(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.approval !== "pending") throw new HttpError(409, "not_pending", `${doc.number} isn't waiting for approval.`);
  doc.set({ approval: "approved", approvalNote: "", decidedBy: actor.id, decidedAt: new Date() });
  await doc.save();
  const v = view(doc.toObject() as unknown as Doc);
  await tellRecorder(actor, doc.createdBy, v, true, "");
  return v;
}

/**
 * An owner rejects an expense, with a reason: it doesn't count, isn't owed, can't be paid, and a
 * purchase's stock and equipment come off again. To fix one, record it again.
 */
export async function rejectExpense(actor: CurrentUser, id: string, reason: unknown) {
  const doc = await load(actor, id);
  if (doc.approval !== "pending") throw new HttpError(409, "not_pending", `${doc.number} isn't waiting for approval.`);
  const note = typeof reason === "string" ? reason.trim() : "";
  if (!note || note.length > 300)
    throw new HttpError(400, "invalid_reason", "Say why, so they can put it right (up to 300 characters).", "reason");
  await withTransaction(async (session) => {
    doc.$session(session);
    doc.set({ approval: "rejected", approvalNote: note, decidedBy: actor.id, decidedAt: new Date() });
    await doc.save();
    const movements = await StockMovementModel.find({ "source.kind": "purchase", "source.id": doc._id }).session(
      session,
    );
    for (const m of movements) await m.softDelete();
    const assets = await AssetModel.find({ expenseId: doc._id }).session(session);
    for (const a of assets) await a.softDelete();
  });
  const v = view(doc.toObject() as unknown as Doc);
  await tellRecorder(actor, doc.createdBy, v, false, note);
  return v;
}

/** Whoever recorded an expense hears what the owner decided (not the owner deciding their own). */
async function tellRecorder(
  actor: CurrentUser,
  recorder: unknown,
  expense: ExpenseView,
  approved: boolean,
  note: string,
) {
  if (!recorder || String(recorder) === actor.id) return;
  const who = await UserModel.findOne({ _id: recorder, status: "active" }, { email: 1, name: 1 }).lean();
  if (!who) return;
  await sendTemplate(
    actor.businessId,
    who.email,
    expenseDecided({
      name: who.name,
      owner: actor.name,
      number: expense.number,
      description: expense.description,
      amountKobo: expense.amountKobo,
      approved,
      note,
      link: `${appOrigin()}/expenses?open=${expense.id}`,
    }),
  ).catch((error) => console.error("[expenses] decision email", error));
}

/** How many expenses are waiting for an owner. */
export async function pendingApprovals(businessId: string) {
  await connectDb();
  return ExpenseModel.countDocuments({ businessId, approval: "pending" });
}
