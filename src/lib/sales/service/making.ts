import "server-only";

import { Types } from "mongoose";

import { type OrderInput, type OrderLine, orderTotal, validateOrder } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { listBatches } from "@/lib/batches/service";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { syncOrderInvoice } from "@/lib/invoices/service";
import { BatchModel } from "@/models/batch";
import { nextSequence } from "@/models/counter";
import { CustomerModel } from "@/models/customer";
import { SalesOrderModel } from "@/models/sales-order";

import { fresh } from "./changing";
import { outstanding, priceFor } from "./prices";

const credit = (name: string, owed: number, adding: number, limit: number) =>
  new HttpError(
    409,
    "over_credit",
    `${name} would owe ${formatNaira(owed + adding)}, over their limit of ${formatNaira(limit)}. Save anyway only if you've agreed it.`,
    undefined,
    { owedKobo: owed, addingKobo: adding, limitKobo: limit },
  );

/**
 * Cleans an order and prices it: on a contract's days every line takes the contract's price (it
 * can't be typed over); otherwise each line keeps the price given.
 */
export async function prepare(actor: Pick<CurrentUser, "businessId" | "farmId">, input: Record<string, unknown>) {
  const { businessId } = actor;
  const lines = Array.isArray(input.lines) ? (input.lines as Record<string, unknown>[]) : input.lines;
  const values = {
    customerId: input.customerId,
    deliveryDate: input.deliveryDate,
    deliveryKobo: input.deliveryKobo ?? 0,
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
    lines: Array.isArray(lines)
      ? lines.map((l) => ({
          batchId: l?.batchId,
          birds: l?.birds,
          weightGrams: l?.weightGrams ?? 0,
          priceKobo: l?.priceKobo,
          pricing: l?.pricing ?? "perKg",
          // An estimate passed back (not weighed) is worked out again, never taken as a weighing.
          ...(l?.weighed === false && { weighed: false }),
        }))
      : lines,
    eggLines: Array.isArray(input.eggLines)
      ? (input.eggLines as Record<string, unknown>[]).map((l) => ({ trays: l?.trays, priceKobo: l?.priceKobo }))
      : (input.eggLines ?? []),
    chickLines: Array.isArray(input.chickLines)
      ? (input.chickLines as Record<string, unknown>[]).map((l) => ({ chicks: l?.chicks, priceKobo: l?.priceKobo }))
      : (input.chickLines ?? []),
  };
  // A contract decides the price before the price itself is checked.
  const customerOk = typeof values.customerId === "string" && Types.ObjectId.isValid(values.customerId);
  const dayOk = typeof values.deliveryDate === "string" && isISODate(values.deliveryDate);
  const price =
    customerOk && dayOk ? await priceFor(businessId, values.customerId as string, values.deliveryDate as string) : null;
  if (price?.contract && Array.isArray(values.lines))
    values.lines = values.lines.map((l) => ({ ...l, pricing: price.pricing, priceKobo: price.priceKobo }));
  const errors = validateOrder(values);
  const [field] = Object.keys(errors);
  if (field) throw new HttpError(400, "invalid_order", errors[field as keyof typeof errors]!, field);
  const v = values as OrderInput;
  await estimateWeights(actor.farmId, v.lines);
  const customer = await CustomerModel.findOne(
    { _id: v.customerId, businessId },
    { name: 1, status: 1, creditLimitKobo: 1 },
  ).lean();
  if (!customer || customer.status !== "active")
    throw new HttpError(400, "invalid_order", "Choose a customer on the list.", "customerId");
  const batchIds = [...new Set(v.lines.map((l) => l.batchId))];
  const batches = await BatchModel.find({ businessId, _id: { $in: batchIds } }, { code: 1, status: 1 }).lean();
  v.lines.forEach((l, i) => {
    const b = batches.find((x) => String(x._id) === l.batchId);
    if (!b) throw new HttpError(400, "invalid_order", "Choose a batch on the farm.", `lines.${i}.batchId`);
    if (b.status === "closed")
      throw new HttpError(409, "closed", `${b.code} is closed: its birds are all accounted for.`, `lines.${i}.batchId`);
  });
  return { values: v, contractId: price?.contract?.id ?? null, customer };
}

/**
 * Weighing is never required: a per-kg line with no weight is priced on its batch's weight (the
 * last weighing, or the weight it's grown to) times the birds, marked as not weighed. A weight
 * given is a weighing.
 */
async function estimateWeights(farmId: string, lines: OrderLine[]) {
  const unweighed = lines.filter((l) => !(l.weightGrams > 0) || l.weighed === false);
  for (const l of lines) l.weighed = !unweighed.includes(l);
  if (!unweighed.some((l) => l.pricing === "perKg")) return;
  const batches = new Map((await listBatches(farmId, lagosToday())).map((b) => [b.id, b]));
  for (const l of unweighed)
    if (l.pricing === "perKg") {
      const b = batches.get(l.batchId);
      const each = b ? (b.totals.lastWeight?.grams ?? b.targetWeightGrams) : 0;
      l.weightGrams = Math.round(each * l.birds);
    }
}

export function checkCredit(
  customer: { name: string; creditLimitKobo?: number | null },
  owed: number,
  total: number,
  confirm: unknown,
) {
  const limit = customer.creditLimitKobo;
  if (confirm !== true && limit !== null && limit !== undefined && owed + total > limit)
    throw credit(customer.name, owed, total, limit);
}

/**
 * Books an order, and its invoice with it (a draft, not sent): one step, nothing to redo later.
 * Over the customer's limit it's refused with the figures, unless `confirm` says it was agreed.
 */
export async function createOrder(actor: CurrentUser, input: Record<string, unknown>) {
  await connectDb();
  // Sent again (a phone back online): the order it booked the first time.
  const rid = requestIdOf(input.requestId);
  const earlier = rid
    ? await SalesOrderModel.findOne({ businessId: actor.businessId, clientRequestId: rid }).lean()
    : null;
  if (earlier) return fresh(actor.businessId, earlier._id);
  const { values, contractId, customer } = await prepare(actor, input);
  const total = orderTotal(values);
  checkCredit(customer, await outstanding(actor.businessId, values.customerId), total, input.confirm);
  const year = values.deliveryDate.slice(0, 4);
  const seq = await nextSequence(actor.businessId, `order:${year}`);
  let doc;
  try {
    doc = await SalesOrderModel.create({
      ...values,
      contractId,
      totalKobo: total,
      number: `SO-${year}-${String(seq).padStart(4, "0")}`,
      businessId: actor.businessId,
      createdBy: actor.id,
      clientRequestId: rid,
    });
  } catch (error) {
    // The same request, twice at once: the other one booked it.
    const won = rid && (error as { code?: number }).code === 11000;
    const other = won
      ? await SalesOrderModel.findOne({ businessId: actor.businessId, clientRequestId: rid }).lean()
      : null;
    if (other) return fresh(actor.businessId, other._id);
    throw error;
  }
  await syncOrderInvoice(actor.businessId, actor.id, doc._id);
  return fresh(actor.businessId, doc._id);
}

/** A client's id for one request ("8 to 64 letters, digits, - or _"), or null. */
export const requestIdOf = (v: unknown) => (typeof v === "string" && /^[\w-]{8,64}$/.test(v) ? v : null);
