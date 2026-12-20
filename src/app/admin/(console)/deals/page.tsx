import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { DealsDesk } from "./_components/deals-desk";
import { Allowed } from "../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Deals" };

/**
 * Every deal agreed, across businesses (deal.create): views, what deals forgo, each deal's history,
 * its dates moved or ended, and a new deal priced before and after.
 */
export default function DealsPage() {
  return (
    <Allowed href="/deals">
      <Suspense>
        <Desk />
      </Suspense>
    </Allowed>
  );
}

async function Desk() {
  await connection();
  const admin = await requireAdminPage();
  return <DealsDesk canChange={canAdmin(admin.role, "deal.create")} />;
}
