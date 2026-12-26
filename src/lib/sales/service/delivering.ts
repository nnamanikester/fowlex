import "server-only";

import { type ChickLine, type EggLine, type OrderLine, orderTotal, orderChicks, orderTrays } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { listBatches } from "@/lib/batches/service";
import { chicksInStock, eggTraysInStock, syncOrderChicks, syncOrderEggs } from "@/lib/inventory/movements";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { assertDeliveryCoversPaid, syncOrderInvoice } from "@/lib/invoices/service";
import { BatchModel } from "@/models/batch";

import { fresh, load, saveDoc, stale } from "./changing";
import { checkCredit, prepare } from "./making";
import { outstanding } from "./prices";

/** The eggs to deliver are in stock (those this order already took count as there). */
export async function assertEggs(farmId: string, values: { eggLines: EggLine[] }, orderId: unknown) {
  const trays = orderTrays(values);
  if (!trays) return;
  const have = await eggTraysInStock(farmId, orderId);
  if (trays > have)
    throw new HttpError(
      409,
      "not_enough_eggs",
      `Only ${Math.max(0, Math.floor(have)).toLocaleString("en-NG")} trays of eggs are in stock; this order takes ${trays.toLocaleString("en-NG")}.`,
      "eggLines",
    );
}

/** The day-old chicks to deliver are in stock (those this order already took count as there). */
export async function assertChicks(farmId: string, values: { chickLines?: ChickLine[] }, orderId: unknown) {
  const chicks = orderChicks(values);
  if (!chicks) return;
  const have = await chicksInStock(farmId, orderId);
  if (chicks > have)
    throw new HttpError(
      409,
      "not_enough_chicks",
      `Only ${Math.max(0, have).toLocaleString("en-NG")} day-old chicks are in stock; this order takes ${chicks.toLocaleString("en-NG")}.`,
      "chickLines",
    );
}

/** No batch gives more birds than it has; `own` (the order's birds already out) count as there. */
export async function assertBirds(
  farmId: string,
  lines: OrderLine[],
  own: { batchId: unknown; birds: number }[],
  on: string,
) {
  const batches = new Map((await listBatches(farmId, lagosToday())).map((b) => [b.id, b]));
  const back = new Map<string, number>();
  for (const l of own) back.set(String(l.batchId), (back.get(String(l.batchId)) ?? 0) + l.birds);
  const wanted = new Map<string, number>();
  for (const l of lines) wanted.set(l.batchId, (wanted.get(l.batchId) ?? 0) + l.birds);
  for (const [batchId, birds] of wanted) {
    const b = batches.get(batchId)!;
    if (b.placedOn > on)
      throw new HttpError(409, "not_placed", `${b.code}'s chicks weren't placed by then.`, "deliveredOn");
    const has = b.liveBirds + (back.get(batchId) ?? 0);
    if (birds > has)
      throw new HttpError(
        409,
        "not_enough_birds",
        `${b.code} has ${has.toLocaleString("en-NG")} birds left, not ${birds.toLocaleString("en-NG")}.`,
        `lines.${lines.findIndex((l) => l.batchId === batchId)}.birds`,
      );
  }
  return wanted;
}

/**
 * The birds are handed over: with the birds and weight as delivered (a per-kg line must be
 * weighed), priced by the contract running on the day they went. The birds leave their batches'
 * live count, so no batch can deliver more than it has; a growing batch moves to selling.
 */
export async function deliverOrder(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  if (doc.status !== "pending")
    throw new HttpError(409, "not_pending", `${doc.number} is ${doc.status}, not waiting to be delivered.`);
  const on = input.deliveredOn === undefined || input.deliveredOn === "" ? today : input.deliveredOn;
  if (typeof on !== "string" || !isISODate(on) || on > today)
    throw new HttpError(400, "invalid_order", "Choose the day it was delivered: today or before.", "deliveredOn");
  const { values, contractId, customer } = await prepare(actor, {
    customerId: String(doc.customerId),
    deliveryDate: on,
    deliveryKobo: input.deliveryKobo ?? doc.deliveryKobo,
    notes: input.notes ?? doc.notes,
    lines:
      input.lines ??
      doc.lines.map((l) => ({
        batchId: String(l.batchId),
        birds: l.birds,
        weightGrams: l.weightGrams,
        priceKobo: l.priceKobo,
        pricing: l.pricing,
        weighed: l.weighed,
      })),
    eggLines: input.eggLines ?? (doc.eggLines ?? []).map((l) => ({ trays: l.trays, priceKobo: l.priceKobo })),
    chickLines: input.chickLines ?? (doc.chickLines ?? []).map((l) => ({ chicks: l.chicks, priceKobo: l.priceKobo })),
  });
  const wanted = await assertBirds(actor.farmId, values.lines, [], on);
  await assertEggs(actor.farmId, values, doc._id);
  await assertChicks(actor.farmId, values, doc._id);
  // Paid in advance: fine, as long as what's delivered comes to at least what was paid.
  await assertDeliveryCoversPaid(actor.businessId, doc, { ...values, deliveredOn: on });
  const total = orderTotal(values);
  checkCredit(customer, await outstanding(actor.businessId, values.customerId, doc._id), total, input.confirm);
  doc.set({ ...values, contractId, totalKobo: total, status: "delivered", deliveredOn: on });
  await saveDoc(doc);
  await syncOrderEggs(actor, { ...doc.toObject(), trays: orderTrays(values) });
  await syncOrderChicks(actor, { ...doc.toObject(), chicks: orderChicks(values) });
  // Delivering birds means the batch is selling.
  await BatchModel.updateMany(
    { businessId: actor.businessId, _id: { $in: [...wanted.keys()] }, status: "active" },
    { $set: { status: "selling" } },
  );
  await syncOrderInvoice(actor.businessId, actor.id, doc._id, { delivered: true });
  return fresh(actor.businessId, doc._id);
}
