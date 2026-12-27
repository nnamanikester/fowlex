import { Suspense } from "react";
import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";

import { AnalyticsPart, ChecksPart, StockPart, UsedNotBoughtPart } from "./_components/inventory-parts";
import { InventoryTabs } from "./_components/inventory-tabs";
import { LinkButton } from "@/components/ui/button";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part, TableSkeleton } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { farmsInView, pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  return (
    <RequirePermission permission="inventory.read">
      <PageHeader
        help="/inventory"
        title="Inventory"
        description="How long the feed lasts, what to reorder and what stock is worth: then every item in the store."
      />
      <Suspense fallback={<PageSkeleton title={false} />}>
        <Inventory searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Inventory({ searchParams }: Pick<PageProps<"/inventory">, "searchParams">) {
  const query = await searchParams;
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Inventory" what="stock" />;
  const today = await requestToday();
  // Every farm in view: the stock list shows each farm's items; the rest opens one farm, chosen here.
  const { user, farms: choice } = await pageFarm(signedIn, query.farm);
  const stock = query.view === "stock";
  const farms = stock ? await farmsInView(signedIn) : [];
  const part = { user, today, query };
  // Checks and counts waiting, above either tab: each farm's while every farm's stock is in view.
  const checks =
    stock && signedIn.allFarms ? (
      farms.map((f) => (
        <OnFarm key={f.id} farmId={f.id}>
          <Part fallback={null} label={`${f.name}'s counts to check`}>
            <ChecksPart {...part} farmId={f.id} param={`counts-${f.id}`} />
          </Part>
        </OnFarm>
      ))
    ) : (
      <Part fallback={null} label="Counts to check">
        <ChecksPart {...part} farmId={user.farmId} />
      </Part>
    );
  const tabs = (current: "analytics" | "stock") => (
    <div className="mb-4 space-y-4">
      <InventoryTabs current={current} equipment={can(signedIn.role, "expense.read")} />
      {can(user.role, "log.write") && (
        <LinkButton href="/inventory/count" variant="secondary" size="sm">
          <ClipboardList /> Count the store
        </LinkButton>
      )}
      {checks}
    </div>
  );
  if (!stock)
    return (
      <OnFarm farmId={user.farmId}>
        {tabs("analytics")}
        <FarmTabs farms={choice} current={user.farmId} what="stock" />
        {/* Used and never bought needs doing, whichever tab Inventory opens on. */}
        <div className="mb-4">
          <Part fallback={null} label="Used and never bought">
            <UsedNotBoughtPart user={user} />
          </Part>
        </div>
        <Part fallback={<PageSkeleton cards={4} chart title={false} />} label="The stock's analytics">
          <AnalyticsPart user={user} today={today} period={readRange(query, today)} />
        </Part>
      </OnFarm>
    );
  return (
    <>
      {tabs("stock")}
      <Part fallback={<TableSkeleton rows={8} />} label="The stock">
        <StockPart user={user} today={today} farms={farms} />
      </Part>
    </>
  );
}
