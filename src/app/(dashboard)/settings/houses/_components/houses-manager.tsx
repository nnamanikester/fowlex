"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { AddHouseFlow, HouseAnswers } from "./house-flow";
import { ConfirmDialog, EmptyState, Fab, Panel } from "@/components/kit";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/auth/client";
import { type HouseInput, STATUS_LABELS, SYSTEM_LABELS, VENTILATION_LABELS } from "@/lib/houses/rules";
import type { HouseView } from "@/lib/houses/service";
import { refreshWhenOnline } from "@/lib/offline/outbox";

const STATUS_TONE: Record<HouseInput["status"], BadgeTone> = {
  active: "success",
  maintenance: "warning",
  retired: "neutral",
};
const count = (n: number) => n.toLocaleString("en-NG");

/** The farm's houses as cards: add one (a flow), or open one's answers to change it. Owners only. */
export function HousesManager({ houses, density }: { houses: HouseView[]; density: number }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<HouseView | "new" | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const inUse = houses.filter((h) => h.status === "active");
  const current = editing && editing !== "new" ? editing : null;
  const saved = (message: string) => {
    setEditing(null);
    setDeleting(false);
    toast.success(message);
    refreshWhenOnline(router);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          {houses.length ? (
            <>
              <span className="num font-semibold text-fg">{inUse.length}</span> in use ·{" "}
              <span className="num font-semibold text-fg">{count(inUse.reduce((n, h) => n + h.capacity, 0))}</span>{" "}
              birds of space
            </>
          ) : (
            "Batches are placed in houses. Add each house (pen) on the farm."
          )}
        </p>
        <Button size="sm" className="hidden lg:inline-flex" onClick={() => setEditing("new")}>
          <Plus /> Add house
        </Button>
      </div>

      {houses.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Warehouse />}
            title="No houses yet"
            description="Add each house with how many birds it holds. Batches are placed in them."
            action={
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus /> Add a house
              </Button>
            }
          />
        </Panel>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {houses.map((house) => (
            <li key={house.id}>
              <button
                type="button"
                onClick={() => setEditing(house)}
                aria-label={`${house.name}, ${count(house.capacity)} birds, ${STATUS_LABELS[house.status]}. Edit`}
                className="focus-ring flex w-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong active:bg-surface-subtle"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="text-lg font-bold text-fg-heading">{house.name}</span>
                  <Badge tone={STATUS_TONE[house.status]}>{STATUS_LABELS[house.status]}</Badge>
                </span>
                <span className="num text-2xl font-semibold text-fg">
                  {count(house.capacity)} <span className="text-sm font-normal text-fg-muted">birds</span>
                </span>
                <span className="text-xs text-fg-subtle">
                  {[
                    house.floorAreaSqm ? `${count(house.floorAreaSqm)} m²` : null,
                    house.floorAreaSqm ? `${(house.capacity / house.floorAreaSqm).toFixed(1)} birds/m²` : null,
                    SYSTEM_LABELS[house.system],
                    VENTILATION_LABELS[house.ventilation].split(" (")[0],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              <Link
                href={`/batches/houses/${house.id}`}
                className="focus-ring mt-1.5 inline-block rounded px-1 text-sm font-semibold text-brand-fg underline-offset-4 hover:underline"
              >
                See what&apos;s in {house.name}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Fab label="Add house" icon={<Plus />} onClick={() => setEditing("new")} />

      {editing === "new" && (
        <AddHouseFlow houses={houses} density={density} onClose={() => setEditing(null)} onSaved={saved} />
      )}
      {current && !deleting && (
        <HouseAnswers
          key={current.id}
          house={current}
          density={density}
          onClose={() => setEditing(null)}
          onSaved={saved}
          onDelete={() => setDeleting(true)}
        />
      )}

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${current?.name ?? "this house"}?`}
        description="It leaves your list of houses. A house that has held batches can't be deleted; mark it retired instead."
        confirmLabel="Delete house"
        onConfirm={async () => {
          if (!current) return;
          await apiRequest(`/api/houses/${current.id}`, "DELETE");
          saved(`${current.name} deleted.`);
        }}
      />
    </div>
  );
}
