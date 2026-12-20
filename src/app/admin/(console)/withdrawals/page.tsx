import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { WithdrawalsDesk } from "./_components/withdrawals-desk";
import { Allowed } from "../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Withdrawals" };

/**
 * Businesses' withdrawals (payments.read): what needs a decision now and why each is flagged,
 * approved or rejected with a reason, low-risk ones together, a failed transfer sent again
 * (withdrawal.review); freezing one business or all of them, and the limits per country
 * (withdrawals.freeze).
 */
export default function WithdrawalsPage() {
  return (
    <Allowed href="/withdrawals">
      <Suspense>
        <Desk />
      </Suspense>
    </Allowed>
  );
}

async function Desk() {
  await connection();
  const admin = await requireAdminPage();
  return (
    <WithdrawalsDesk
      canReview={canAdmin(admin.role, "withdrawal.review")}
      canFreeze={canAdmin(admin.role, "withdrawals.freeze")}
    />
  );
}
