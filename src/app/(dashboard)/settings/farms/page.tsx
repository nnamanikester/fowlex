import { Suspense } from "react";
import type { Metadata } from "next";

import { FarmsManager } from "./_components/farms-manager";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { listFarms } from "@/lib/farms/manage";

export const metadata: Metadata = { title: "Farms" };

export default function FarmsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Farms />
    </Suspense>
  );
}

async function Farms() {
  const actor = await requireUser();
  return <FarmsManager farms={await listFarms(actor.businessId)} />;
}
