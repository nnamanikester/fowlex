import { Suspense } from "react";
import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";

import { InventoryBoard } from "./_components/inventory-board";
import { InventoryAnalyticsView } from "./_components/inventory-analytics";
import { InventoryTabs } from "./_components/inventory-tabs";
import { UsedNotBought } from "./_components/used-not-bought";
import { CountsToCheck } from "./_components/counts-to-check";
import { LinkButton } from "@/components/ui/button";
import { waitingCounts } from "@/lib/inventory/counts";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches, loadCategories, loadItems, loadSuppliers, requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  return (
    <RequirePermission permission="inventory.read">
      <PageHeader
        title="Inventory"
        description="How long the feed lasts, what to reorder and what stock is worth: then every item in the store."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Inventory searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Inventory({ searchParams }: Pick<PageProps<"/inventory">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  if (user.allFarms || user.noFarm) return <FarmFirst title="Inventory" what="stock" />;
  const now = await requestToday();
  // Equipment and what stock is worth are money: only for those who see it.
  const money = can(user.role, "expense.read");
  // Counts waiting to be checked, for those who put stock right; counting, for anyone who logs.
  const counts = can(user.role, "inventory.write") ? await waitingCounts(user.farmId) : [];
  const tabs = (current: "analytics" | "stock") => (
    <div className="mb-4 space-y-4">
      <InventoryTabs current={current} equipment={money} />
      {can(user.role, "log.write") && (
        <LinkButton href="/inventory/count" variant="secondary" size="sm">
          <ClipboardList /> Count the store
        </LinkButton>
      )}
      <CountsToCheck counts={counts} />
    </div>
  );
  if (query.view !== "stock") {
    const period = readRange(query, now);
    const [data, items] = await Promise.all([inventoryAnalytics(user.farmId, period, now), loadItems(user.farmId)]);
    return (
      <>
        {tabs("analytics")}
        {/* Used and never bought needs doing, whichever tab Inventory opens on. */}
        <div className="mb-4">
          <UsedNotBought items={items} linked={can(user.role, "expense.write")} />
        </div>
        <InventoryAnalyticsView
          data={money ? data : { ...data, valueKobo: 0, startValueKobo: 0, values: [], feedCost: [] }}
          period={period}
          money={money}
        />
      </>
    );
  }
  const canBuy = can(user.role, "expense.write");
  const [items, suppliers, batches, categories] = await Promise.all([
    loadItems(user.farmId),
    canBuy ? loadSuppliers(user.businessId) : Promise.resolve([]),
    canBuy ? loadBatches(user.farmId) : Promise.resolve([]),
    loadCategories(user.businessId),
  ]);
  return (
    <>
      {tabs("stock")}
      <InventoryBoard
        items={items}
        canWrite={can(user.role, "inventory.write")}
        showMoney={can(user.role, "expense.read")}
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
    </>
  );
}
