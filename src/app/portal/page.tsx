import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StatementDownload } from "./_components/statement-download";
import { ContactPart, ContractsPart, HeaderPart, InvoicesPart, OrdersPart, OwedPart } from "./_components/portal-parts";
import { ListCardSkeleton, Panel, Part, StatCardSkeleton } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/current-user";
import { homeFor } from "@/lib/auth/permissions";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Customer portal" };

/** Where customers land: what they owe and how to pay, their invoices, orders, contracts and statement. */
export default function PortalPage() {
  return (
    <Suspense>
      <Portal />
    </Suspense>
  );
}

/** Each part loads on its own (17.11): what's owed first, then the invoices, orders and contracts. */
async function Portal() {
  const user = await requireUser();
  if (user.role !== "customer") redirect(homeFor(user.role));
  const today = await requestToday();
  const part = { user, today };
  return (
    <>
      <Part fallback={<Skeleton className="h-9 w-64" />} label="Your account">
        <HeaderPart user={user} />
      </Part>
      <Part fallback={<StatCardSkeleton spark={false} />} label="What you owe">
        <OwedPart {...part} />
      </Part>
      <Part fallback={<ListCardSkeleton rows={3} />} label="Your invoices">
        <InvoicesPart {...part} />
      </Part>
      <Panel title="Statement" description="Everything billed and paid over a period, as a PDF.">
        <StatementDownload today={today} />
      </Panel>
      <Part fallback={<ListCardSkeleton rows={2} />} label="Your orders">
        <OrdersPart user={user} />
      </Part>
      <Part fallback={null} label="Your contracts">
        <ContractsPart {...part} />
      </Part>
      <Part fallback={null} label="How to reach the farm">
        <ContactPart user={user} />
      </Part>
    </>
  );
}
