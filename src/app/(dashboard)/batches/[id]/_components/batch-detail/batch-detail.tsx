"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  Hammer,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  RotateCcw,
  ShoppingCart,
  Sprout,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { CloseFlow } from "../close-flow";
import { BreakEvenPanel } from "../break-even";
import { CostsTab } from "../costs-tab";
import { PickUpFlow } from "../../../_components/pickup-flow";
import { HealthTab, type StockChoice } from "../health-tab";
import { BatchSheet } from "../../../_components/batch-sheet";
import { PHASE_TONE } from "../../../_components/batches-board";
import { HealthAlerts } from "@/components/health-alerts";
import { ConfirmDialog, EmptyState, Panel, StatCard } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { apiRequest } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";
import { type CountedFeed } from "@/lib/batches/kpis";
import {
  formatAge,
  LAYER_STAGE_LABELS,
  layerTimeline,
  pointOfLayOn,
  stageLabel,
  targetDate,
} from "@/lib/batches/rules";
import type { BatchCosts } from "@/lib/batches/costs";
import type { BatchView } from "@/lib/batches/service";
import type { BatchProjection } from "@/lib/forecast/projections";
import type { CategoryView } from "@/lib/expenses/categories";
import { needsAttention, vaccinationPlan, withdrawalUntil } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import type { HouseView } from "@/lib/houses/service";
import type { LogView } from "@/lib/logs/service";
import { cn } from "@/lib/utils";

import { DailyLogs } from "./daily-logs";
import { HeadingToSale } from "./heading-to-sale";
import { TABS, type Tab, day, n } from "./helpers";
import { Laying } from "./laying";
import { Performance } from "./performance";
import { PlacementPanels } from "./placement-panels";

/** One batch: where it stands, its placement and targets, and (as later steps arrive) its records. */
export function BatchDetail({
  batch: b,
  houses,
  logs,
  health,
  today,
  tab,
  canWrite,
  canLog,
  canManageHouses,
  costs = null,
  stock = [],
  categories = [],
  hatcheries = [],
  canSpend = false,
  sales,
  projection = null,
  trayKobo = null,
  feed = null,
}: {
  /** The feed its counts say (Phase 14.4): shares of counts, and "about" since the last one. */
  feed?: CountedFeed | null;
  /** Where it's heading to its sale (for those who see the money, while it's growing). */
  projection?: BatchProjection | null;
  /** What a tray of eggs sells for, for a laying flock's forecast; null when not known or not shown. */
  trayKobo?: number | null;
  /** The orders its birds went on (for those who see sales); none hides the tab. */
  sales?: React.ReactNode;
  /** What the batch has cost (for those who see money); null hides the money. */
  costs?: BatchCosts | null;
  /** Drugs and vaccines in stock, for health records. */
  stock?: StockChoice[];
  categories?: CategoryView[];
  hatcheries?: { id: string; name: string; chicks: boolean }[];
  canSpend?: boolean;
  batch: BatchView;
  houses: HouseView[];
  logs: LogView[];
  health: HealthView[];
  canLog: boolean;
  today: string;
  tab: Tab;
  canWrite: boolean;
  canManageHouses: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [closing, setClosing] = React.useState(false);
  const [pickingUp, setPickingUp] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);
  const open = b.phase !== "closed";

  const action = useAction();
  const setStatus = (status: "active" | "selling") =>
    action.run(() => apiRequest(`/api/batches/${b.id}/status`, "POST", { status }), {
      progress: status === "selling" ? `Moving ${b.code} to selling…` : `Moving ${b.code} back to growing…`,
      success: status === "selling" ? `${b.code} is now selling.` : `${b.code} is back to growing.`,
      onSuccess: () => router.refresh(),
    });

  const daysLeft = b.targetSellAgeDays - b.ageDays;
  const layer = b.type === "layer" ? layerTimeline(b, today) : null;
  const plan = vaccinationPlan(
    b,
    new Map(health.filter((e) => e.scheduleKey).map((e) => [e.scheduleKey!, e.date])),
    today,
  );
  const withdrawal = open ? withdrawalUntil(health, today) : null;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/batches"
          className="focus-ring inline-flex items-center gap-1 rounded-md text-sm text-fg-muted hover:text-fg"
        >
          <ArrowLeft className="size-4" aria-hidden /> Batches
        </Link>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-fg-heading">{b.code}</h1>
              <Badge tone={PHASE_TONE[b.phase]}>{stageLabel(b, today)}</Badge>
            </div>
            <p className="text-sm text-fg-muted">
              <Link
                href={`/batches/houses/${b.houseId}`}
                className="focus-ring rounded font-medium text-fg underline-offset-4 hover:underline"
              >
                {b.houseName}
              </Link>{" "}
              · {b.breed} · placed {day(b.placedOn)}
            </p>
          </div>
          {canWrite && (
            <Menu
              label={`${b.code} actions`}
              align="end"
              trigger={({ ref, ...props }) => (
                <Button ref={ref} variant="secondary" size="icon" aria-label={`${b.code} actions`} {...props}>
                  <MoreHorizontal />
                </Button>
              )}
            >
              {!open && (
                <MenuItem changes icon={<RotateCcw />} onSelect={() => setReopening(true)}>
                  Reopen batch
                </MenuItem>
              )}
              {open && (
                <MenuItem changes icon={<Pencil />} onSelect={() => setEditing(true)}>
                  Edit batch
                </MenuItem>
              )}
              {b.phase === "active" && (
                <MenuItem changes icon={<ShoppingCart />} onSelect={() => void setStatus("selling")}>
                  Start selling
                </MenuItem>
              )}
              {b.phase === "selling" && (
                <MenuItem changes icon={<Sprout />} onSelect={() => void setStatus("active")}>
                  Back to growing
                </MenuItem>
              )}
              {open && b.phase !== "planned" && (
                <MenuItem changes icon={<Archive />} onSelect={() => setClosing(true)}>
                  Close batch
                </MenuItem>
              )}
              {open && <MenuSeparator />}
              {open && (
                <MenuItem icon={<Trash2 />} tone="danger" onSelect={() => setDeleting(true)}>
                  Delete batch
                </MenuItem>
              )}
            </Menu>
          )}
        </div>
      </div>

      <nav
        aria-label="Batch sections"
        className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:px-0"
      >
        {TABS.filter(([id]) => (id !== "costs" || costs) && (id !== "sales" || sales)).map(([id, label]) => (
          <Link
            key={id}
            href={id === "overview" ? `/batches/${b.id}` : `/batches/${b.id}?tab=${id}`}
            scroll={false}
            aria-current={tab === id ? "page" : undefined}
            className={cn(
              "focus-ring -mb-px shrink-0 whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors",
              tab === id ? "border-brand text-fg" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {b.phase === "planned" && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-info-line bg-info-subtle px-4 py-3 text-sm">
          <span className="flex-1 text-fg">
            <strong>Booked:</strong> {n(b.bookedChicks ?? b.placed)} chicks
            {b.supplierName ? ` from ${b.supplierName}` : ""}, to pick up{" "}
            {b.placedOn === today ? "today" : day(b.placedOn)}. When you collect them, tap Chicks picked up.
          </span>
          {canWrite && (
            <Button size="sm" onClick={() => setPickingUp(true)}>
              <PackageCheck /> Chicks picked up
            </Button>
          )}
        </div>
      )}
      {!open && b.closedOn && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-line bg-surface-muted px-4 py-3 text-sm text-fg"
        >
          <Archive className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
          <span>
            Closed on <strong>{day(b.closedOn)}</strong>. Its daily logs and health record are locked.
          </span>
        </div>
      )}
      {open && b.phase !== "planned" && b.liveBirds === 0 && canWrite && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-success-line bg-success-subtle px-4 py-3 text-sm"
        >
          <span className="flex-1 text-fg">Every bird is accounted for. Close the batch to lock its records.</span>
          <Button size="sm" onClick={() => setClosing(true)}>
            Close batch
          </Button>
        </div>
      )}

      {tab === "overview" ? (
        <>
          <HealthAlerts
            attention={b.phase === "planned" ? [] : needsAttention(plan)}
            withdrawal={withdrawal}
            href={`/batches/${b.id}?tab=health`}
          />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Live birds" value={n(b.liveBirds)} hint={`of ${n(b.placed)} placed`} />
            <StatCard
              label="Age"
              value={b.phase === "planned" ? "Not placed" : formatAge(b.ageDays).split(" · ")[0]}
              hint={b.phase === "planned" ? `Arrives ${day(b.placedOn)}` : formatAge(b.ageDays).split(" · ")[1]}
            />
            <StatCard
              label="Mortality"
              value={`${b.placed ? (((b.totals.deaths + b.totals.culls) / b.placed) * 100).toFixed(1) : "0.0"}%`}
              hint={`${n(b.totals.deaths)} dead, ${n(b.totals.culls)} culled${b.totals.sold ? `, ${n(b.totals.sold)} sold` : ""}`}
            />
            {layer ? (
              <StatCard
                label={LAYER_STAGE_LABELS[layer.stage]}
                value={layer.text}
                hint={`Point of lay ${day(pointOfLayOn(b))}`}
              />
            ) : (
              <StatCard
                label="To target"
                value={
                  b.phase === "planned" ? `${b.targetSellAgeDays} days` : daysLeft > 0 ? `${daysLeft} days` : "Reached"
                }
                hint={`${(b.targetWeightGrams / 1000).toFixed(1)} kg by ${day(targetDate(b))}`}
              />
            )}
          </div>

          {/* Sale weight, FCR to it and the growth curve are a broiler's: a layer has none. */}
          {/* What to sell at, for those who see the money; a layer's birds earn by laying instead. */}
          {!layer && costs && b.phase !== "planned" && (
            <BreakEvenPanel batch={b} costs={costs} costsHref={`/batches/${b.id}?tab=costs`} />
          )}
          {!layer && b.phase !== "planned" && <Performance batch={b} logs={logs} feed={feed} today={today} />}
          {!layer && projection && <HeadingToSale p={projection} />}
          {layer && b.phase !== "planned" && <Laying batch={b} logs={logs} today={today} trayKobo={trayKobo} />}

          <PlacementPanels batch={b} layer={!!layer} costs={costs} canSpend={canSpend} />
        </>
      ) : tab === "costs" && costs ? (
        <CostsTab batch={b} costs={costs} categories={categories} canSpend={canSpend} />
      ) : tab === "health" ? (
        <HealthTab
          batch={b}
          plan={plan}
          events={health}
          today={today}
          canLog={canLog && open}
          canWrite={canWrite}
          stock={stock}
        />
      ) : tab === "logs" ? (
        <DailyLogs logs={logs} batch={b} canLog={canLog && open} />
      ) : tab === "sales" && sales ? (
        sales
      ) : (
        <Panel>
          <EmptyState
            icon={<Hammer />}
            title="Not built yet"
            description={`${TABS.find(([id]) => id === tab)![1]} for this batch arrive in step ${TABS.find(([id]) => id === tab)![2]} of the build plan.`}
          />
        </Panel>
      )}

      {canWrite && (
        <BatchSheet
          open={editing}
          onClose={() => setEditing(false)}
          batch={b}
          houses={houses}
          today={today}
          canManageHouses={canManageHouses}
          hatcheries={hatcheries}
          onSaved={(saved) => {
            setEditing(false);
            toast.success(`${saved.code} saved.`);
            router.refresh();
          }}
        />
      )}

      {pickingUp && <PickUpFlow batch={b} houses={houses} today={today} onClose={() => setPickingUp(false)} />}
      {closing && (
        <CloseFlow
          batch={b}
          lastRecord={[b.placedOn, ...logs.map((l) => l.endDate ?? l.date), ...health.map((e) => e.date)]
            .sort()
            .at(-1)!}
          today={today}
          canLog={canLog}
          onClose={() => setClosing(false)}
        />
      )}
      <ConfirmDialog
        open={reopening}
        onOpenChange={setReopening}
        title={`Reopen ${b.code}?`}
        description="Its logs and health record unlock, and it shows as selling again. Do this only if it was closed by mistake."
        confirmLabel="Reopen batch"
        destructive={false}
        onConfirm={async () => {
          await apiRequest(`/api/batches/${b.id}/reopen`, "POST");
          toast.success(`${b.code} is open again.`);
          router.refresh();
        }}
      />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${b.code}?`}
        description="It leaves your batches and reports. It stays in the audit log."
        confirmLabel="Delete batch"
        typeToConfirm={b.code}
        onConfirm={async () => {
          await apiRequest(`/api/batches/${b.id}`, "DELETE");
          toast.success(`${b.code} deleted.`);
          router.replace("/batches");
          router.refresh();
        }}
      />
    </div>
  );
}
