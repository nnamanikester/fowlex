import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ItemDetail } from "./_components/item-detail";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches, loadCategories, loadItems, loadMovements, loadSuppliers, requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { OnFarm } from "@/components/on-farm";
import { farmOptions } from "@/lib/farms/options";
import { recordFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Stock item" };

export default function ItemPage({ params, searchParams }: PageProps<"/inventory/[id]">) {
  return (
    <RequirePermission permission="inventory.read">
      <Suspense fallback={<PageSkeleton />}>
        <Item params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Item({ params, searchParams }: PageProps<"/inventory/[id]">) {
  const signedIn = await requireUser();
  const now = await requestToday();
  const [{ id }, { buy }] = await Promise.all([params, searchParams]);
  if (signedIn.noFarm) return <FarmFirst title="Inventory" what="item" />;
  // Every farm in view: the item opens on its own farm (one of theirs), the switcher left alone.
  const user = await recordFarm(signedIn, "InventoryItem", id);
  if (!user) notFound();
  const canBuy = can(user.role, "expense.write");
  const canWrite = can(user.role, "inventory.write");
  const [items, movements, batches, suppliers, categories, farms] = await Promise.all([
    loadItems(user.farmId),
    loadMovements(user.farmId, id),
    loadBatches(user.farmId),
    canBuy ? loadSuppliers(user.businessId) : Promise.resolve([]),
    loadCategories(user.businessId),
    canWrite ? farmOptions(user.businessId) : Promise.resolve([]),
  ]);
  const item = items.find((i) => i.id === id);
  if (!item) notFound();
  return (
    <OnFarm farmId={user.farmId}>
      <ItemDetail
        item={item}
        movements={movements}
        batches={batches
          .filter((b) => b.phase === "active" || b.phase === "selling")
          .map((b) => ({ id: b.id, code: b.code }))}
        allBatches={Object.fromEntries(batches.map((b) => [b.id, b.code]))}
        today={now}
        canWrite={canWrite}
        farms={farms.filter((f) => f.id !== user.farmId).map((f) => ({ id: f.id, name: f.name }))}
        showMoney={can(user.role, "expense.read")}
        buyNow={buy === "1" && canBuy}
        spending={
          canBuy
            ? {
                categories,
                suppliers,
                items,
                batches: batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code })),
                today: now,
                canWrite: true,
                canPay: can(user.role, "payout.send"),
              }
            : null
        }
      />
    </OnFarm>
  );
}
