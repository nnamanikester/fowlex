"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRightLeft,
  ClipboardCheck,
  MinusCircle,
  PackagePlus,
  Pencil,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { CountFlow } from "./count-flow";
import { ItemTracking } from "./item-tracking";
import { MoveFlow } from "./move-flow";
import { UseFlow } from "./use-flow";
import { ItemSheet } from "../../_components/item-sheet";
import { RecordPurchase } from "../../_components/record-purchase";
import { shortfall } from "../../_components/used-not-bought";
import { type SpendProps, useSpending } from "../../../expenses/_components/expenses-board";
import { FormAlert } from "@/components/auth";
import { ConfirmDialog, EmptyState, Panel, PartFailed, StatCard } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRange } from "@/lib/dates";
import type { ItemView } from "@/lib/inventory/items";
import type { MovementView } from "@/lib/inventory/movements";
import { CATEGORY_LABELS, quantity, trackingOf } from "@/lib/inventory/rules";
import { type LedgerRow, MOVEMENT_LABELS } from "@/lib/inventory/stock";
import { formatNaira } from "@/lib/money";
import { savedOnPhone } from "@/lib/flows/words";
import { newObjectId } from "@/lib/offline/object-id";
import { refreshWhenOnline, sendOrKeep, useOutbox } from "@/lib/offline/outbox";
import { onHandAfter, waitingMoves } from "@/lib/inventory/on-phone";
import { AsOf } from "@/components/offline/as-of";
import { OnThisPhone } from "@/components/offline/on-this-phone";
import { useKeptLater } from "@/components/offline/use-kept";
import { useLaterState } from "@/lib/use-later";

const day = (d: string) => formatRange({ from: d, to: d });
type Action = "opening" | "count" | "usage";

/** What a history line says: "Used", or for stock moved between farms, where to or from. */
const label = (m: MovementView) =>
  m.transfer ? `Moved ${m.quantity < 0 ? "to" : "from"} ${m.transfer.farm}` : MOVEMENT_LABELS[m.type];

/** One stock item: what's on hand and its value, every movement, and counting or using stock. */
export function ItemDetail({
  item,
  movements: history,
  batches,
  allBatches,
  today,
  canWrite,
  showMoney = true,
  spending = null,
  buyNow = false,
  farms = [],
}: {
  /** The business's other farms, to move stock to: none when it has one farm. */
  farms?: { id: string; name: string }[];
  /** Opens Buy more straight away (from a low-stock alert). */
  buyNow?: boolean;
  /** Costs and values are money: hidden from farm hands. */
  showMoney?: boolean;
  spending?: SpendProps | null;
  item: ItemView;
  /** Its history: on its way from the server (17.5), drawn as it lands, or already here. */
  movements: Promise<LedgerRow<MovementView>[]> | LedgerRow<MovementView>[];
  batches: { id: string; code: string }[];
  allBatches: Record<string, string>;
  today: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  // Its history as it lands, kept on the phone; with no signal, what this phone last saw.
  const later = useKeptLater(useLaterState(history), { part: "inventory.item-history", args: { id: item.id } });
  const movements = later.state === "landed" ? later.value : [];
  // Used, moved or counted on this phone and not sent yet: shown at once, the stock "about".
  const { queued } = useOutbox();
  const waiting = React.useMemo(() => waitingMoves(queued).filter((m) => m.itemId === item.id), [queued, item.id]);
  const [action, setAction] = React.useState<Action | null>(null);
  const buying = useSpending(
    spending ?? { categories: [], suppliers: [], items: [], batches: [], today, canWrite: false, canPay: false },
    // Opened to buy (a link from a list): a short item starts filled in to put it right.
    {
      spend: buyNow && spending && item.onHand >= 0 ? { kind: "stock", itemId: item.id } : null,
    },
  );
  // A short item opened to buy (a link from the warning) puts it right in its own flow.
  const [recording, setRecording] = React.useState(buyNow && !!spending && item.onHand < 0);
  const [editing, setEditing] = React.useState(false);
  const [moving, setMoving] = React.useState(false);
  const [removing, setRemoving] = React.useState<MovementView | null>(null);
  const q = (n: number) => quantity(n, item.unit);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/inventory"
          className="focus-ring inline-flex items-center gap-1 rounded-md text-sm text-fg-muted hover:text-fg"
        >
          <ArrowLeft className="size-4" aria-hidden /> Inventory
        </Link>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-fg-heading">{item.name}</h1>
              {item.low && <Badge tone="warning">Low</Badge>}
              {item.onHand < 0 && <Badge tone="warning">Not bought</Badge>}
              {item.archived && <Badge>Archived</Badge>}
            </div>
            <p className="text-sm text-fg-muted">
              {CATEGORY_LABELS[item.category]} · {item.unitKg ? `${item.unitKg} kg ${item.unit}` : `per ${item.unit}`}
            </p>
          </div>
          {canWrite && (
            <Button changes variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="On hand"
          value={waiting.length ? `about ${q(onHandAfter(item.onHand, waiting))}` : q(item.onHand)}
          hint={item.reorderLevel !== null ? `Reorder below ${q(item.reorderLevel)}` : "No reorder level"}
        />
        {showMoney && (
          <>
            <StatCard label="Value" value={formatNaira(item.valueKobo)} hint="At average cost" />
            <StatCard
              label="Average cost"
              value={item.avgCostKobo === null ? "–" : formatNaira(item.avgCostKobo)}
              hint={`Per ${item.unit}`}
            />
          </>
        )}
        <StatCard
          label="Used this month"
          value={
            later.state !== "landed"
              ? "–"
              : q(
                  -movements
                    .filter((m) => m.type === "usage" && m.date.slice(0, 7) === today.slice(0, 7))
                    .reduce((n, m) => n + m.quantity, 0),
                )
          }
          hint="Logs and usage"
        />
      </div>

      {item.onHand < 0 && (
        <FormAlert title={`${shortfall(item)}`}>
          <p>
            {spending
              ? "Record what was bought and what it cost, so the stock is right and the cost counts. Or count what's on the shelf."
              : "An owner or manager can record what was bought and what it cost."}
          </p>
          {spending && (
            <Button size="sm" className="mt-2" onClick={() => setRecording(true)}>
              <ShoppingCart /> Record the purchase
            </Button>
          )}
        </FormAlert>
      )}

      {(canWrite || spending) && (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {spending && (
            <Button onClick={() => buying.spend({ kind: "stock", itemId: item.id })}>
              <ShoppingCart /> Buy more
            </Button>
          )}
          {canWrite && later.state === "landed" && !movements.length && (
            <Button changes variant="secondary" onClick={() => setAction("opening")}>
              <PackagePlus /> Opening stock
            </Button>
          )}
          {canWrite && (
            <>
              <Button changes variant="secondary" onClick={() => setAction("count")}>
                <ClipboardCheck /> Count stock
              </Button>
              {/* Drugs and vaccines are given through a batch's health record (Phase 14). */}
              {trackingOf(item) !== "batch" && (
                <Button changes variant="secondary" onClick={() => setAction("usage")}>
                  <MinusCircle /> Record usage
                </Button>
              )}
              {farms.length > 0 && (
                <Button changes variant="secondary" onClick={() => setMoving(true)}>
                  <ArrowRightLeft /> Move to another farm
                </Button>
              )}
            </>
          )}
        </div>
      )}

      <ItemTracking item={item} canWrite={canWrite} />

      <Panel title="History" flush>
        {waiting.length > 0 && (
          <ul className="divide-y divide-line border-b border-line" aria-label="On this phone">
            {waiting.map((m, i) => (
              <li key={`${m.requestId}-${i}`} className="flex items-center gap-3 px-5 py-3.5">
                <span className="min-w-0 flex-1 font-semibold text-fg">{m.label}</span>
                <OnThisPhone />
              </li>
            ))}
          </ul>
        )}
        {"takenAt" in later && later.takenAt && <AsOf takenAt={later.takenAt} className="px-5 pt-3" />}
        {later.state === "waiting" ? (
          <HistorySkeleton />
        ) : later.state === "failed" ? (
          <PartFailed error={later.error} retry={() => router.refresh()} label="Its history" className="border-0" />
        ) : movements.length ? (
          <ul className="divide-y divide-line">
            {movements.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-5 py-3.5">
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block font-semibold text-fg">
                    {label(m)}
                    {m.batchId && allBatches[m.batchId] && (
                      <span className="font-normal text-fg-muted"> · {allBatches[m.batchId]}</span>
                    )}
                  </span>
                  <span className="block text-xs text-fg-muted">
                    {[day(m.date), m.source?.kind === "daily-log" && "from the daily log", m.notes]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="num text-right">
                  <span
                    className={m.quantity < 0 ? "block font-semibold text-fg" : "block font-semibold text-success-fg"}
                  >
                    {m.quantity > 0 ? "+" : "−"}
                    {q(Math.abs(m.quantity))}
                  </span>
                  <span className="block text-xs text-fg-subtle">
                    {showMoney && `${formatNaira(Math.abs(m.valueKobo))} · `}
                    {q(m.balance)} left
                  </span>
                </span>
                {canWrite && !m.source && (
                  <button
                    type="button"
                    aria-label={`Delete this ${m.transfer ? "move" : MOVEMENT_LABELS[m.type].toLowerCase()} record`}
                    onClick={() => setRemoving(m)}
                    className="focus-ring grid size-9 shrink-0 place-items-center rounded-lg text-fg-subtle hover:bg-surface-subtle hover:text-danger-fg"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<PackagePlus />}
            title="No stock recorded yet"
            description="Add what's on the shelf now as opening stock. Purchases add to it, and logs take feed off."
          />
        )}
      </Panel>

      {(action === "count" || action === "opening") && (
        <CountFlow
          key={action}
          item={item}
          today={today}
          opening={action === "opening"}
          onClose={() => setAction(null)}
          onSaved={() => refreshWhenOnline(router)}
        />
      )}
      {action === "usage" && (
        <UseFlow
          item={item}
          batches={batches}
          today={today}
          onClose={() => setAction(null)}
          onSaved={() => refreshWhenOnline(router)}
        />
      )}
      {moving && (
        <MoveFlow
          item={item}
          farms={farms}
          today={today}
          showMoney={showMoney}
          onClose={() => setMoving(false)}
          onSaved={() => refreshWhenOnline(router)}
        />
      )}
      {editing && (
        <ItemSheet
          item={item}
          onClose={() => setEditing(false)}
          onSaved={(message) => {
            setEditing(false);
            toast.success(message);
            if (message.endsWith("deleted.")) router.replace("/inventory");
            router.refresh();
          }}
        />
      )}
      {spending && buying.sheets}
      {spending && recording && (
        <RecordPurchase
          item={item}
          suppliers={spending.suppliers}
          today={today}
          onClose={() => setRecording(false)}
          onDone={() => router.refresh()}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing?.transfer ? "Undo this move?" : "Delete this stock record?"}
        description={
          removing?.transfer
            ? `The stock goes back, here and on ${removing.transfer.farm}. It stays in the audit log.`
            : "Stock on hand and its value are worked out again without it. It stays in the audit log."
        }
        confirmLabel={removing?.transfer ? "Undo move" : "Delete record"}
        onConfirm={async () => {
          const what = removing!.transfer ? "Move undone on both farms" : "Stock record deleted";
          const sent = await sendOrKeep(
            `/api/inventory/movements/${removing!.id}`,
            {},
            { requestId: newObjectId(), label: what, method: "DELETE" },
          );
          toast.success(sent.queued ? savedOnPhone(what) : `${what}.`);
          refreshWhenOnline(router);
        }}
      />
    </div>
  );
}

/** The history arriving: a few lines the shape of its own. */
function HistorySkeleton() {
  return (
    <div role="status" aria-label="Loading its history">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-line px-5 py-3.5 last:border-0">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}
