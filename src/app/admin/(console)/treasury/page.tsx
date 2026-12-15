import type { Metadata } from "next";

import { TreasuryBoard } from "./_components/treasury-board";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Treasury" };

/**
 * Fowlex's Paystack beside the platform wallet (payments.read): both balances and the difference,
 * both ledgers, money still waiting for Paystack (payments.check), the funding account
 * (wallet.correct) and, once, Open the wallets (super admin).
 */
export default function TreasuryPage() {
  return (
    <Allowed href="/treasury">
      <TreasuryBoard />
    </Allowed>
  );
}
