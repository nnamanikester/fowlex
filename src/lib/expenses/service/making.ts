import "server-only";

import { Types } from "mongoose";

import {
  CATEGORY_FOR_ITEM,
  describeLines,
  type ExpenseCategory,
  type ExpenseInput,
  expenseTotal,
  validateExpense,
} from "../rules";
import { checkAssetFromExpense, createAssetFromExpense } from "@/lib/assets/service";
import { assertCategory } from "../categories-service";
import { repeatMonthly } from "@/lib/recurring/service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { can } from "@/lib/auth/permissions";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { readSettings } from "@/lib/settings/service";
import { type Category, type ItemInput, nameKey, tidyName } from "@/lib/inventory/rules";
import { BatchModel } from "@/models/batch";
import { nextSequence } from "@/models/counter";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";
import { SupplierModel } from "@/models/supplier";
import { createRecipient, resolveAccount } from "@/lib/paystack/banks";
import type { BankAccount } from "@/lib/suppliers/rules";
import { createSupplier } from "@/lib/suppliers/service";

import { askOwners } from "./approvals";
import { type Doc, type ExpenseView, view } from "./views";

/** "₦1,000 for 3": the price for one, to the kobo (halves up), from a line given whole. */
const unitOf = (totalKobo: number, quantity: number) => Math.floor(totalKobo / quantity + 0.5);

export function clean(input: Record<string, unknown>, today: string, { keepBulk = false } = {}) {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : (v ?? ""));
  const id = (v: unknown) => (v === "" || v === undefined ? null : v);
  const lines = Array.isArray(input.lines)
    ? input.lines.map((l: Record<string, unknown>) => ({
        itemId: l?.newItem ? "" : l?.itemId,
        quantity: l?.quantity,
        // Given whole ("₦3,000 for the lot"): the line counts at that, the price for one worked out.
        ...(l?.totalKobo !== undefined && l?.totalKobo !== null
          ? {
              totalKobo: l.totalKobo,
              unitCostKobo:
                typeof l.totalKobo === "number" && typeof l.quantity === "number" && l.quantity > 0
                  ? unitOf(l.totalKobo, l.quantity)
                  : l.unitCostKobo,
            }
          : { unitCostKobo: l?.unitCostKobo }),
        // Only a saved expense's own bulk lines stay bulk: nobody sends one in.
        ...(keepBulk && l?.bulk === true && { bulk: true }),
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

export async function resolve(actor: CurrentUser, values: ExpenseInput, created: NewItem[] = []) {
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
            costKobo: l.totalKobo ?? null,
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
