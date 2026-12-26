import "server-only";

import { type ClientSession } from "mongoose";

import { release } from "../ledger";
import { accountLabel, notifyOwners } from "../security";
import { withTransaction } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { withdrawalOutcome } from "@/lib/emails/templates";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { WithdrawalModel } from "@/models/withdrawal";

import { type Lean } from "./views";

// ——— Letting go of one that never went ———

/**
 * A withdrawal that never reached Paystack ends (rejected, expired or cancelled): its status moves
 * once and the hold is released in the same transaction, then the owners hear. Nothing if it moved
 * already.
 */
export async function giveBack(
  w: Pick<Lean, "_id" | "walletTxId">,
  status: "rejected" | "expired" | "cancelled",
  {
    failure,
    decision,
    session,
  }: { failure: string; decision?: { by: string; approved: boolean; reason: string }; session?: ClientSession },
) {
  const run = async (s: ClientSession) => {
    const done = await WithdrawalModel.findOneAndUpdate(
      { _id: w._id, status: { $in: ["approval", "review", "pending"] }, sentAt: null },
      {
        $set: {
          status,
          failure: failure.slice(0, 300),
          settledAt: new Date(),
          ...(decision && { decision: { ...decision, at: new Date() } }),
        },
      },
      { session: s, returnDocument: "after", ...ALL_BUSINESSES },
    ).lean<Lean>();
    if (!done) return null;
    await release(done.walletTxId, { status: "cancelled", failure: failure.slice(0, 300), session: s });
    return done;
  };
  const done = session ? await run(session) : await withTransaction(run);
  if (done && !session) await tellOutcome(done);
  return done;
}

export async function tellOutcome(w: Lean) {
  await notifyOwners(w.businessId, (owner) =>
    withdrawalOutcome({
      name: owner.name,
      amount: w.amountKobo,
      currency: w.currency,
      account: accountLabel(w.bank),
      status: w.status,
      reason: w.status === "success" ? "" : w.decision?.reason || (w.failure as string),
      link: `${appOrigin()}/wallet`,
    }),
  );
}
