import { Suspense } from "react";
import type { Metadata } from "next";

import { PaymentsSettings } from "./_components/payments-settings";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { paymentsOverview } from "@/lib/payments/online";

export const metadata: Metadata = { title: "Payments" };

/** How customers pay the business: online through Fowlex, or recorded by hand (chosen first in setup). */
export default function PaymentsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Payments />
    </Suspense>
  );
}

async function Payments() {
  const user = await requireUser();
  return <PaymentsSettings initial={await paymentsOverview(user)} />;
}
