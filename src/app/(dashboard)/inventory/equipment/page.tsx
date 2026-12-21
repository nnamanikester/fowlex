import { Suspense } from "react";
import type { Metadata } from "next";

import { EquipmentBoard } from "./_components/equipment-board";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { InventoryTabs } from "../_components/inventory-tabs";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadAssets, loadBatches, loadCategories, loadItems, loadSuppliers, requestToday } from "@/lib/page-data";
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
      <Suspense fallback={<PageSkeleton />}>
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
  const now = await requestToday();
  const canWrite = can(user.role, "expense.write");
  const [assets, suppliers, items, batches, categories] = await Promise.all([
    loadAssets(user.businessId, pageOfQuery(query).page),
    canWrite ? loadSuppliers(user.businessId) : Promise.resolve([]),
    canWrite ? loadItems(user.farmId) : Promise.resolve([]),
    canWrite ? loadBatches(user.farmId) : Promise.resolve([]),
    loadCategories(user.businessId),
  ]);
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="store" />
      <EquipmentBoard
        assets={assets}
        today={now}
        canWrite={canWrite}
        spending={{
          categories,
          suppliers,
          items,
          batches: batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code })),
          today: now,
          canWrite,
          canPay: can(user.role, "payout.send"),
        }}
      />
    </OnFarm>
  );
}
