import { Suspense } from "react";
import type { Metadata } from "next";

import { EquipmentPart } from "./_components/equipment-part";
import { RequirePermission } from "../../_components/require-permission";
import { InventoryTabs } from "../_components/inventory-tabs";
import { PageHeader, Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";
import { pageOfQuery } from "@/lib/paging";

export const metadata: Metadata = { title: "Equipment" };

export default function EquipmentPage({ searchParams }: PageProps<"/inventory/equipment">) {
  return (
    <RequirePermission permission="expense.read">
      <PageHeader title="Inventory" description="Equipment that lasts years, and what it's worth as it wears." />
      <InventoryTabs current="equipment" />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Equipment searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Equipment({ searchParams }: Pick<PageProps<"/inventory/equipment">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Inventory" what="equipment" />;
  // Equipment is the business's; what's bought for it goes into one farm's store, chosen here.
  const query = await searchParams;
  const { user, farms } = await pageFarm(signedIn, query.farm);
  const today = await requestToday();
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="store" />
      <Part fallback={<TableSkeleton rows={6} />} label="The equipment">
        <EquipmentPart user={user} today={today} page={pageOfQuery(query).page} />
      </Part>
    </OnFarm>
  );
}
