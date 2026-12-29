"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, LoaderCircle, Plus, Search, ShoppingCart } from "lucide-react";

import { type SpendProps, useSpending } from "../../expenses/_components/expenses-board";
import { AddItemFlow } from "./add-item-flow";
import { RecordPurchase } from "./record-purchase";
import { UsedNotBought } from "./used-not-bought";
import { EmptyState, Fab, Panel } from "@/components/kit";
import { FarmFilter, farmNameOf } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OnThisPhone } from "@/components/offline/on-this-phone";
import { savedOnPhone } from "@/lib/flows/words";
import { withWaiting } from "@/lib/inventory/on-phone";
import { newObjectId } from "@/lib/offline/object-id";
import { useAction } from "@/lib/use-action";
import type { ItemView } from "@/lib/inventory/items";
import {
  type Category,
  CATEGORIES,
  CATEGORY_LABELS,
  COMMON_ITEMS,
  type ItemInput,
  nameKey,
  quantity,
} from "@/lib/inventory/rules";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { refreshWhenOnline, sendOrKeep, useOutbox } from "@/lib/offline/outbox";

/** A stock item, saying whose it is while every farm is in view. */
export type FarmItem = ItemView & { farmId?: string };
/** Changed by what's waiting on this phone: its numbers are "about" until it sends. */
const onPhone = (item: FarmItem) => !!(item as { onPhone?: boolean }).onPhone;

/**
 * The farm's stock items, searchable and filtered by kind; each opens a sheet to edit it. While
 * every farm is in view, each farm's items, saying whose, with a farm filter; buying stock is for
 * one farm at a time.
 */
export function InventoryBoard({
  items: fromServer,
  canWrite,
  showMoney = true,
  spending = null,
}: {
  items: FarmItem[];
  canWrite: boolean;
  /** Stock values are money: hidden from farm hands. */
  showMoney?: boolean;
  /** What buying stock needs, for those who can record spending; null hides it. */
  spending?: SpendProps | null;
}) {
  const router = useRouter();
  // What's used, moved or counted on this phone counts at once, as "about", until it sends.
  const { queued } = useOutbox();
  const items = React.useMemo(() => withWaiting(fromServer, queued), [fromServer, queued]);
  const { farms, allFarms } = useWorkspace();
  const everyFarm = allFarms && farms.length > 1;
  const [adding, setAdding] = React.useState(false);
  const [farm, setFarm] = React.useState("");
  // The farm a purchase is for: the row's, or the one filtered to.
  const [buyFarm, setBuyFarm] = React.useState("");
  // Lists from the page carry each row's farm while every farm is in view.
  const onBuyFarm = <T extends object>(list: T[]) =>
    everyFarm ? list.filter((x) => (x as { farmId?: string }).farmId === buyFarm) : list;
  const spend = spending && { ...spending, items: onBuyFarm(spending.items), batches: onBuyFarm(spending.batches) };
  const buying = useSpending(spend ?? EMPTY_SPEND);
  const buy = (forFarm: string | undefined, start: Parameters<typeof buying.spend>[0]) => {
    setBuyFarm(forFarm ?? "");
    buying.spend(start);
  };
  // Used but never bought, being put right: its own flow (record-purchase.tsx).
  const [recording, setRecording] = React.useState<FarmItem | null>(null);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<Category | "all">("all");
  const [showArchived, setShowArchived] = React.useState(false);

  const active = items.filter((i) => (showArchived || !i.archived) && (!farm || i.farmId === farm));
  const present = CATEGORIES.filter((c) => active.some((i) => i.category === c));
  const shown = active.filter(
    (i) =>
      (category === "all" || i.category === category) && (!query.trim() || nameKey(i.name).includes(nameKey(query))),
  );
  const have = new Set(items.map((i) => nameKey(i.name)));
  // Every farm in view: a common item opens the sheet, which asks whose it is.
  const suggestions = everyFarm ? [] : COMMON_ITEMS.filter((c) => !have.has(nameKey(c.name)));

  const quick = useAction();
  const quickAdd = (item: ItemInput) =>
    quick.run(
      () =>
        sendOrKeep(
          "/api/inventory/items",
          { ...item, id: newObjectId() },
          { requestId: newObjectId(), label: `${item.name} added` },
        ),
      {
        key: item.name,
        success: (sent) => (sent.queued ? savedOnPhone(`${item.name} added`) : `${item.name} added.`),
        toastError: true,
        onSuccess: () => refreshWhenOnline(router),
      },
    );

  return (
    <div className="space-y-4">
      {items.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Boxes />}
            title="Nothing in stock yet"
            description="Buy what you need, or add the feed, drugs, litter and fuel you already keep. Daily logs take feed off."
            action={
              spending || canWrite ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {spending && (
                    <Button size="sm" onClick={() => buy(farm, { kind: "stock" })}>
                      <ShoppingCart /> Buy stock
                    </Button>
                  )}
                  {canWrite && (
                    <Button changes size="sm" variant="secondary" onClick={() => setAdding(true)}>
                      <Plus /> Add an item
                    </Button>
                  )}
                </div>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <>
          {showMoney && (
            <p className="text-sm text-fg-muted">
              Stock worth{" "}
              <span className="num font-semibold text-fg">
                {formatNaira(items.reduce((sum, i) => sum + (i.archived ? 0 : i.valueKobo), 0))}
              </span>
              {items.some((i) => i.low) && (
                <>
                  {" · "}
                  <span className="font-semibold text-warning-fg">{items.filter((i) => i.low).length} running low</span>
                </>
              )}
            </p>
          )}
          <UsedNotBought
            items={items}
            onRecord={
              spending
                ? (i) => {
                    setBuyFarm((i as FarmItem).farmId ?? "");
                    setRecording(i);
                  }
                : undefined
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-56">
              <span className="sr-only">Search items</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                aria-hidden
              />
              <Input
                type="search"
                placeholder="Search items"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </label>
            <FarmFilter value={farm} onChange={setFarm} />
            {spending && (!everyFarm || farm) && (
              <Button size="sm" onClick={() => buy(farm, { kind: "stock" })}>
                <ShoppingCart /> Buy stock
              </Button>
            )}
            {canWrite && (
              <Button
                changes
                size="sm"
                variant="secondary"
                className="hidden lg:inline-flex"
                onClick={() => setAdding(true)}
              >
                <Plus /> Add item
              </Button>
            )}
          </div>
          <div
            role="radiogroup"
            aria-label="Kind of item"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0"
          >
            {(["all", ...present] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  "focus-ring shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium",
                  category === c
                    ? "border-brand bg-brand-subtle text-brand-fg"
                    : "border-line bg-surface text-fg-muted",
                )}
              >
                {c === "all" ? "All" : CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>

          {shown.length ? (
            <Panel flush>
              <ul className="divide-y divide-line">
                {shown.map((item) => (
                  <li key={item.id}>
                    <OnFarm farmId={item.farmId ?? null}>
                      <Link
                        href={`/inventory/${item.id}`}
                        className="focus-ring flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-surface-subtle"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-fg">{item.name}</span>
                            {item.low && <Badge tone="warning">Low</Badge>}
                            {item.onHand < 0 && <Badge tone="warning">Not bought</Badge>}
                            {item.archived && <Badge>Archived</Badge>}
                            {onPhone(item) && <OnThisPhone />}
                          </span>
                          <span className="block text-xs text-fg-muted">
                            {[
                              CATEGORY_LABELS[item.category],
                              item.unitKg ? `${item.unitKg} kg ${item.unit}` : `per ${item.unit}`,
                              item.reorderLevel !== null && `reorder below ${quantity(item.reorderLevel, item.unit)}`,
                              everyFarm && item.farmId && farmNameOf(farms, item.farmId),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                          <span className="block font-semibold text-fg">
                            {onPhone(item) ? "about " : ""}
                            {quantity(item.onHand, item.unit)}
                          </span>
                          {showMoney && (
                            <span className="block text-xs text-fg-subtle">{formatNaira(item.valueKobo)}</span>
                          )}
                        </span>
                      </Link>
                    </OnFarm>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : (
            <Panel>
              <EmptyState icon={<Search />} title="No matching items" description="Try another name or kind." />
            </Panel>
          )}
          {items.some((i) => i.archived) && (
            <button
              type="button"
              className="focus-ring rounded-md text-sm font-medium text-brand-fg"
              onClick={() => setShowArchived((s) => !s)}
            >
              {showArchived ? "Hide archived items" : "Show archived items"}
            </button>
          )}
        </>
      )}

      {canWrite && suggestions.length > 0 && (
        <section aria-labelledby="common-items" className="space-y-2">
          <h2 id="common-items" className="text-sm font-semibold text-fg">
            Add common items
          </h2>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button
                key={s.name}
                type="button"
                disabled={quick.busy}
                aria-busy={quick.isPending(s.name) || undefined}
                onClick={() => void quickAdd(s)}
                className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 py-1.5 text-sm text-fg enabled:hover:bg-surface-subtle disabled:cursor-wait disabled:opacity-60"
              >
                {quick.isPending(s.name) ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Plus className="size-3.5" aria-hidden />
                )}{" "}
                {s.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {canWrite && <Fab label="Add item" icon={<Plus />} onClick={() => setAdding(true)} />}
      {spending && (everyFarm ? <OnFarm farmId={buyFarm || null}>{buying.sheets}</OnFarm> : buying.sheets)}
      {spending && recording && (
        <OnFarm farmId={recording.farmId ?? null}>
          <RecordPurchase
            item={recording}
            suppliers={spending.suppliers}
            today={spending.today}
            onClose={() => setRecording(null)}
            onDone={() => router.refresh()}
          />
        </OnFarm>
      )}

      {adding && <AddItemFlow onClose={() => setAdding(false)} onAdded={() => refreshWhenOnline(router)} />}
    </div>
  );
}

const EMPTY_SPEND: SpendProps = {
  categories: [],
  suppliers: [],
  items: [],
  batches: [],
  today: "",
  canWrite: false,
  canPay: false,
};
