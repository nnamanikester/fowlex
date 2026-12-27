import { Suspense } from "react";
import type { Metadata } from "next";

import { PaymentsPart } from "./_components/payments-part";
import { ListCardSkeleton, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Payments" };

/** How customers pay the business: online through Fowlex, or recorded by hand (chosen first in setup). */
export default function PaymentsPage() {
  return (
    <Suspense fallback={<ListCardSkeleton rows={2} />}>
      <Payments />
    </Suspense>
  );
}

async function Payments() {
  const user = await requireUser();
  return (
    <Part fallback={<ListCardSkeleton rows={2} />} label="How customers pay">
      <PaymentsPart user={user} />
    </Part>
  );
}
