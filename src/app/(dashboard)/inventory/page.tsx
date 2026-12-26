import { Suspense } from "react";
import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";

import { InventoryBoard } from "./_components/inventory-board";
import { InventoryAnalyticsView } from "./_components/inventory-analytics";
import { InventoryTabs } from "./_components/inventory-tabs";
import { UsedNotBought } from "./_components/used-not-bought";
import { CountsToCheck } from "./_components/counts-to-check";
import { StoreChecks } from "./_components/store-checks";
import { LinkButton } from "@/components/ui/button";
import { waitingCounts } from "@/lib/inventory/counts";
import { openStoreChecks } from "@/lib/inventory/store-check";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches, loadCategories, loadItems, loadSuppliers, requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { farmsInView, pageFarm } from "@/lib/farms/service";
import { pagedOf, pageOfQuery } from "@/lib/paging";

export const metadata: Metadata = { title: "Inventory" };

/** Store counts waiting to be checked, shown a page at a time above the stock. */
const COUNTS_PAGE = 10;

export default function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  return (
    <RequirePermission permission="inventory.read">
      <PageHeader
        help="/inventory"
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
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Inventory" what="stock" />;
  const now = await requestToday();
  // Equipment and what stock is worth are money: only for those who see it.
  const money = can(signedIn.role, "expense.read");
  // Every farm in view: the stock list shows each farm's items; the rest opens one farm, chosen here.
  const { user, farms: choice } = await pageFarm(signedIn, query.farm);
  const farms = query.view === "stock" ? await farmsInView(signedIn) : [];
  // Counts waiting to be checked, for those who put stock right; counting, for anyone who logs.
  // A page of them at a time, its page kept in the address (each farm's under its own key).
  const countsOf = async (farmId: string, key: string) => {
    const ask = pageOfQuery(query, { key, size: COUNTS_PAGE });
    return can(user.role, "inventory.write") ? await waitingCounts(farmId, ask) : pagedOf([], 0, ask);
  };
  // More gone than the birds could use (Phase 14.5): an owner says whether it was eaten or lost.
  const checksOf = async (farmId: string) => (user.role === "owner" ? await openStoreChecks(farmId) : []);
  const counts =
    query.view === "stock" && signedIn.allFarms ? (
      await Promise.all(
        farms.map(async (f) => (
          <OnFarm key={f.id} farmId={f.id}>
            <StoreChecks checks={await checksOf(f.id)} />
            <CountsToCheck counts={await countsOf(f.id, `counts-${f.id}`)} param={`counts-${f.id}`} today={now} />
          </OnFarm>
        )),
      )
    ) : (
      <>
        <StoreChecks checks={await checksOf(user.farmId)} />
        <CountsToCheck counts={await countsOf(user.farmId, "counts")} today={now} />
      </>
    );
  const tabs = (current: "analytics" | "stock") => (
    <div className="mb-4 space-y-4">
      <InventoryTabs current={current} equipment={money} />
      {can(user.role, "log.write") && (
        <LinkButton href="/inventory/count" variant="secondary" size="sm">
          <ClipboardList /> Count the store
        </LinkButton>
      )}
      {counts}
    </div>
  );
  if (query.view !== "stock") {
    const period = readRange(query, now);
    const [data, items] = await Promise.all([inventoryAnalytics(user.farmId, period, now), loadItems(user.farmId)]);
    return (
      <OnFarm farmId={user.farmId}>
        {tabs("analytics")}
        <FarmTabs farms={choice} current={user.farmId} what="stock" />
        {/* Used and never bought needs doing, whichever tab Inventory opens on. */}
        <div className="mb-4">
          <UsedNotBought items={items} linked={can(user.role, "expense.write")} />
        </div>
        <InventoryAnalyticsView
          data={money ? data : { ...data, valueKobo: 0, startValueKobo: 0, values: [], feedCost: [] }}
          period={period}
          money={money}
        />
      </OnFarm>
    );
  }
  const canBuy = can(user.role, "expense.write");
  // Each farm in view's items and batches, saying whose they are.
  const ofEach = async <T,>(load: (farmId: string) => Promise<T[]>) =>
    (await Promise.all(farms.map(async (f) => (await load(f.id)).map((x) => ({ ...x, farmId: f.id }))))).flat();
  const [items, suppliers, batches, categories] = await Promise.all([
    ofEach(loadItems),
    canBuy ? loadSuppliers(user.businessId) : Promise.resolve([]),
    canBuy ? ofEach(loadBatches) : Promise.resolve([]),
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
                batches: batches
                  .filter((b) => b.phase !== "closed")
                  .map((b) => ({ id: b.id, code: b.code, farmId: b.farmId })),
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
