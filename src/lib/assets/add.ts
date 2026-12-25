import "server-only";

import { type AssetView, getAsset } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { createExpense } from "@/lib/expenses/service";
import { AssetModel } from "@/models/asset";

/** How equipment already on the farm was paid for: paid (cash, a transfer, POS) or still owed. */
export const EQUIPMENT_PAYMENTS = ["cash", "transfer", "pos", "later"] as const;

/**
 * Adds equipment the farm already has. It was bought with money, so it's recorded as the purchase
 * it was (in spending, paid or owed), with the equipment made from it: one record, as if bought
 * through Spend money. A resent request (`requestId`) finds the one already added.
 */
export async function addEquipment(
  actor: CurrentUser,
  input: Record<string, unknown>,
  today = lagosToday(),
): Promise<AssetView> {
  if (!EQUIPMENT_PAYMENTS.includes(input.paidBy as (typeof EQUIPMENT_PAYMENTS)[number]))
    throw new HttpError(400, "invalid", "Choose how it was paid, or that it's still owed.", "paidBy");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const { expense } = await createExpense(
    actor,
    {
      date: input.purchasedOn,
      category: "equipment",
      description: name,
      amountKobo: input.costKobo,
      method: input.paidBy,
      // Who it was bought from: a saved supplier, or a name.
      supplierId: typeof input.supplierId === "string" && input.supplierId ? input.supplierId : null,
      payeeName: typeof input.payeeName === "string" ? input.payeeName.trim() : "",
      notes: typeof input.notes === "string" ? input.notes : "",
      asset: {
        name,
        kind: input.kind,
        usefulLifeMonths: input.usefulLifeMonths,
        salvageKobo: input.salvageKobo ?? 0,
        notes: input.notes,
      },
    },
    { requestId: typeof input.requestId === "string" ? input.requestId : undefined },
    today,
  ).catch((error: unknown) => {
    if (!(error instanceof HttpError)) throw error;
    // The form's fields are the equipment's: name the one to fix as it knows it.
    const field =
      error.field === "amountKobo"
        ? "costKobo"
        : error.field === "date"
          ? "purchasedOn"
          : error.field === "description"
            ? "name"
            : error.field?.replace(/^asset\./, "");
    throw new HttpError(error.status, error.code, error.message, field);
  });
  const doc = await AssetModel.findOne({ businessId: actor.businessId, expenseId: expense.id }, { _id: 1 }).lean();
  return (await getAsset(actor.businessId, String(doc!._id), today))!;
}
