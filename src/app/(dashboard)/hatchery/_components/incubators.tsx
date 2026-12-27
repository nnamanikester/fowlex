"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Egg, Plus, ReceiptText } from "lucide-react";
import { toast } from "sonner";

import { AddIncubatorFlow, IncubatorAnswers } from "./incubator-flow";
import { ConfirmDialog, EmptyState, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { apiRequest } from "@/lib/auth/client";
import { INCUBATOR_ROLE_LABELS, INCUBATOR_STATUS_LABELS } from "@/lib/hatchery/rules";
import type { HatcheryCosts, IncubatorView } from "@/lib/hatchery/service";
import { formatNaira } from "@/lib/money";

const count = (n: number) => n.toLocaleString("en-NG");
const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/**
 * The hatchery's incubators as cards (add one as a flow, change one an answer at a time), and what running them
 * cost this month: power and fuel charged to the hatchery, and their depreciation. That cost is
 * shared by the eggs set in them by egg-days.
 */
export function Incubators({
  incubators,
  equipment,
  costs,
  canWrite,
}: {
  incubators: IncubatorView[];
  /** Equipment bought as an Incubator, to link one to. */
  equipment: { id: string; name: string }[];
  /** What running them cost this month: its own part (RunningCosts), so it can load on its own. */
  costs?: React.ReactNode;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<IncubatorView | "new" | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const inUse = incubators.filter((i) => i.status === "active");
  const current = editing && editing !== "new" ? editing : null;
  const saved = (message: string) => {
    setEditing(null);
    setDeleting(false);
    toast.success(message);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Incubators"
        description={
          incubators.length ? (
            <>
              <span className="num font-semibold text-fg">{inUse.length}</span> in use, holding{" "}
              <span className="num font-semibold text-fg">{count(inUse.reduce((n, i) => n + i.capacity, 0))}</span> eggs
            </>
          ) : (
            "Breeder flocks' eggs are set in incubators to hatch."
          )
        }
        actions={
          canWrite && incubators.length > 0 ? (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus /> Add incubator
            </Button>
          ) : undefined
        }
      >
        {incubators.length === 0 ? (
          <EmptyState
            icon={<Egg />}
            title="No incubators yet"
            description="Add each incubator with how many eggs it holds. Eggs from breeder flocks are set in them."
            action={
              canWrite ? (
                <Button size="sm" onClick={() => setEditing("new")}>
                  <Plus /> Add an incubator
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {incubators.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  disabled={!canWrite}
                  onClick={() => setEditing(i)}
                  aria-label={`${i.name}, ${count(i.capacity)} eggs, ${INCUBATOR_STATUS_LABELS[i.status]}${canWrite ? ". Edit" : ""}`}
                  className="focus-ring flex w-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors enabled:hover:border-line-strong enabled:active:bg-surface-subtle"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-lg font-bold text-fg-heading">{i.name}</span>
                    <Badge tone={i.status === "active" ? "success" : "neutral"}>
                      {INCUBATOR_STATUS_LABELS[i.status]}
                    </Badge>
                  </span>
                  <span className="num text-2xl font-semibold text-fg">
                    {count(i.capacity)} <span className="text-sm font-normal text-fg-muted">eggs</span>
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {[INCUBATOR_ROLE_LABELS[i.role], i.assetName].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {costs}

      {canWrite && editing === "new" && (
        <AddIncubatorFlow
          incubators={incubators}
          equipment={equipment}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
      {canWrite && current && !deleting && (
        <IncubatorAnswers
          key={current.id}
          incubator={current}
          equipment={equipment}
          onClose={() => setEditing(null)}
          onSaved={saved}
          onDelete={() => setDeleting(true)}
        />
      )}

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${current?.name ?? "this incubator"}?`}
        description="It leaves your list of incubators."
        confirmLabel="Delete incubator"
        onConfirm={async () => {
          if (!current) return;
          await apiRequest(`/api/incubators/${current.id}`, "DELETE");
          saved(`${current.name} deleted.`);
        }}
      />
    </div>
  );
}

/** What running the incubators cost this month: power and fuel charged to the hatchery, and depreciation. */
export function RunningCosts({
  costs,
  canSpend,
  incubators,
}: {
  costs: HatcheryCosts;
  canSpend: boolean;
  /** Whether there are any, to spend on. */
  incubators: number;
}) {
  return (
    <Panel
      title={`Running costs in ${monthName(costs.month)}`}
      description="Shared by the eggs set this month, by how many eggs and for how many days."
      actions={
        canSpend && incubators > 0 ? (
          <LinkButton href="/expenses?spend=1&batch=hatchery" size="sm" variant="secondary">
            <ReceiptText /> Spend on the hatchery
          </LinkButton>
        ) : undefined
      }
    >
      <dl className="grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="text-xs text-fg-subtle">Power, fuel and upkeep</dt>
          <dd className="num font-semibold text-fg">{formatNaira(costs.expensesKobo)}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-subtle">Depreciation</dt>
          <dd className="num font-semibold text-fg">{formatNaira(costs.depreciationKobo)}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-subtle">Total</dt>
          <dd className="num font-semibold text-fg-heading">{formatNaira(costs.totalKobo)}</dd>
        </div>
      </dl>
    </Panel>
  );
}
