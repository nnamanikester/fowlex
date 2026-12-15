import type { Metadata } from "next";

import { WithdrawalsBoard } from "./_components/withdrawals-board";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Withdrawals" };

/**
 * Businesses' withdrawals (payments.read): those waiting for Fowlex's review, approved or rejected
 * with a reason (withdrawal.review); freezing one business or all of them, and the limits per
 * country (withdrawals.freeze). Money waiting for Paystack is checked on Treasury.
 */
export default function WithdrawalsPage() {
  return (
    <Allowed href="/withdrawals">
      <WithdrawalsBoard />
    </Allowed>
  );
}
