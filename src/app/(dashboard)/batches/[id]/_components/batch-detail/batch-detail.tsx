"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowLeft,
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
import { PickUpFlow } from "../../../_components/pickup-flow";
import { BatchSheet } from "../../../_components/batch-sheet";
import { PHASE_TONE } from "../../../_components/batches-board";
import { ConfirmDialog } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { apiRequest, asProblem } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";
import { stageLabel } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import type { BatchOptions } from "@/lib/flows/options";
import { useBatchOptions } from "@/lib/queries/batches";
import { cn } from "@/lib/utils";

import { TABS, type Tab, day, n } from "./helpers";

/**
 * One batch's page around its open tab (17.3): the header (the batch, its house and age), its
 * actions and the tabs show at once with the batch alone; the open tab (`children`) loads its own
 * data as a part. What a sheet chooses from (houses, hatcheries, the last record) is fetched when
 * it opens.
 */
export function BatchDetail({
  batch: b,
  today,
  tab,
  canWrite,
  canLog,
  canManageHouses,
  showCosts = false,
  showSales = false,
  children,
}: {
  batch: BatchView;
  today: string;
  tab: Tab;
  canWrite: boolean;
  canLog: boolean;
  canManageHouses: boolean;
  /** Whether the costs tab shows (for those who see money). */
  showCosts?: boolean;
  /** Whether the sales tab shows (for those who see sales). */
  showSales?: boolean;
  /** The open tab, as its own part. */
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [closing, setClosing] = React.useState(false);
  const [pickingUp, setPickingUp] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);
  const open = b.phase !== "closed";
  // What the sheets choose from, fetched as one opens.
  const loadOptions = useBatchOptions(b.id);
  const [chosen, setChosen] = React.useState<BatchOptions | null>(null);
  const openWith = (show: (open: boolean) => void) => async () => {
    try {
      setChosen(await loadOptions());
      show(true);
    } catch (e) {
      toast.error(asProblem(e).message);
    }
  };

  const action = useAction();
  const setStatus = (status: "active" | "selling") =>
    action.run(() => apiRequest(`/api/batches/${b.id}/status`, "POST", { status }), {
      progress: status === "selling" ? `Moving ${b.code} to selling…` : `Moving ${b.code} back to growing…`,
      success: status === "selling" ? `${b.code} is now selling.` : `${b.code} is back to growing.`,
      onSuccess: () => router.refresh(),
    });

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
                <MenuItem changes icon={<Pencil />} onSelect={() => void openWith(setEditing)()}>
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
                <MenuItem changes icon={<Archive />} onSelect={() => void openWith(setClosing)()}>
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
        {TABS.filter(([id]) => (id !== "costs" || showCosts) && (id !== "sales" || showSales)).map(([id, label]) => (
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
            <Button size="sm" onClick={() => void openWith(setPickingUp)()}>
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
          <Button size="sm" onClick={() => void openWith(setClosing)()}>
            Close batch
          </Button>
        </div>
      )}

      {children}

      {canWrite && chosen && (
        <BatchSheet
          open={editing}
          onClose={() => setEditing(false)}
          batch={b}
          houses={chosen.houses}
          today={today}
          canManageHouses={canManageHouses}
          hatcheries={chosen.hatcheries}
          onSaved={(saved) => {
            setEditing(false);
            toast.success(`${saved.code} saved.`);
            router.refresh();
          }}
        />
      )}

      {pickingUp && chosen && (
        <PickUpFlow batch={b} houses={chosen.houses} today={today} onClose={() => setPickingUp(false)} />
      )}
      {closing && chosen && (
        <CloseFlow
          batch={b}
          lastRecord={chosen.lastRecord ?? b.placedOn}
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
