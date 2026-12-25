"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, ShoppingCart, Wrench } from "lucide-react";
import { toast } from "sonner";

import { AssetSheet } from "./asset-sheet";
import { EquipmentFlow } from "./equipment-flow";
import type { SpendProps } from "../../../expenses/_components/expenses-board";
import { EmptyState, Fab, Panel, StatCard } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListPager } from "@/components/tables/list-params";
import { lifeWords as lifeLabel } from "@/lib/assets/flow";
import { ASSET_KIND_LABELS, ASSET_STATUS_LABELS } from "@/lib/assets/rules";
import type { AssetPage, AssetView } from "@/lib/assets/service";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { refreshWhenOnline } from "@/lib/offline/outbox";

const day = (d: string) => formatRange({ from: d, to: d });

/**
 * The farm's equipment: what it cost, what it's worth now, and what it costs each month. The list is
 * the server's page (`?page=` in the address); the totals are every piece's.
 */
export function EquipmentBoard({
  assets,
  today,
  canWrite,
  spending,
}: {
  assets: AssetPage;
  today: string;
  canWrite: boolean;
  spending: SpendProps;
}) {
  const router = useRouter();
  // Buying equipment, or adding what the farm already has: the same guided flow.
  const [adding, setAdding] = React.useState<"buy" | "have" | null>(null);
  const buy = () => setAdding("buy");
  const [editing, setEditing] = React.useState<AssetView | null>(null);
  const saved = (message: string) => {
    setEditing(null);
    toast.success(message);
    router.refresh();
  };

  return (
    <div className="space-y-4 pt-4">
      {assets.total > 0 && (
        <div className="grid grid-cols-2 gap-3">
          <StatCard
            label="Worth now"
            value={formatNaira(assets.totals.worthKobo)}
            hint={`${assets.totals.inUse} in use`}
          />
          <StatCard label="Costs this month" value={formatNaira(assets.totals.monthlyKobo)} hint="Depreciation" />
        </div>
      )}
      {canWrite && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={buy}>
            <ShoppingCart /> Buy equipment
          </Button>
          <Button changes size="sm" variant="secondary" onClick={() => setAdding("have")}>
            <Plus /> Add what you already have
          </Button>
        </div>
      )}
      {assets.total ? (
        <>
          <Panel flush>
            <ul className="divide-y divide-line">
              {assets.rows.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => setEditing(a)}
                    className="focus-ring flex w-full items-center gap-3 px-5 py-3.5 text-left enabled:hover:bg-surface-subtle"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-fg">{a.name}</span>
                        {a.status !== "in-use" && <Badge>{ASSET_STATUS_LABELS[a.status]}</Badge>}
                      </span>
                      <span className="block text-xs text-fg-muted">
                        {ASSET_KIND_LABELS[a.kind]} · {formatNaira(a.costKobo)} on {day(a.purchasedOn)} · over{" "}
                        {lifeLabel(a.usefulLifeMonths)}
                      </span>
                    </span>
                    <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                      <span className="block font-semibold text-fg">{formatNaira(a.bookValueKobo)}</span>
                      <span className="block text-xs text-fg-subtle">{formatNaira(a.monthlyKobo)} a month</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          <ListPager page={assets.page} size={assets.size} total={assets.total} />
        </>
      ) : (
        <Panel>
          <EmptyState
            icon={<Wrench />}
            title="No equipment yet"
            description="Generators, drinkers, feeders, brooders: their cost is spread over the years they last. Buy them through Spend money, or add what you already have."
            action={
              canWrite ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" onClick={buy}>
                    <ShoppingCart /> Buy equipment
                  </Button>
                  <Button changes size="sm" variant="secondary" onClick={() => setAdding("have")}>
                    <Plus /> Add what you already have
                  </Button>
                </div>
              ) : undefined
            }
          />
        </Panel>
      )}
      {canWrite && <Fab label="Buy equipment" icon={<ShoppingCart />} onClick={buy} />}
      {adding && (
        <EquipmentFlow
          suppliers={spending.suppliers}
          today={today}
          have={adding === "have"}
          onClose={() => setAdding(null)}
          onSaved={() => refreshWhenOnline(router)}
        />
      )}
      {editing && (
        <AssetSheet
          key={editing.id}
          asset={editing}
          today={today}
          onClose={() => setEditing(null)}
          onSaved={saved}
          onDisposed={() => router.refresh()}
        />
      )}
    </div>
  );
}
