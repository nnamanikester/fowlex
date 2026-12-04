"use client";

import Link from "next/link";
import { Pencil, Warehouse } from "lucide-react";

import { BatchCard } from "../../../_components/batches-board";
import { BatchAlerts } from "@/components/batch-alerts";
import { EmptyState, Panel, StatCard } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { formatRange } from "@/lib/dates";
import type { HouseDetail, PastBatch } from "@/lib/houses/detail";
import { STATUS_LABELS, SYSTEM_LABELS, VENTILATION_LABELS } from "@/lib/houses/rules";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString("en-NG");
const day = (d: string) => formatRange({ from: d, to: d });
const STATUS_TONE: Record<HouseDetail["house"]["status"], BadgeTone> = {
  active: "success",
  maintenance: "warning",
  retired: "neutral",
};

const PAST: Column<PastBatch>[] = [
  {
    id: "code",
    header: "Batch",
    cell: (b) => (
      <Link href={`/batches/${b.id}`} className="focus-ring rounded font-mono font-semibold text-fg hover:underline">
        {b.code}
      </Link>
    ),
    sortValue: (b) => b.code,
    csv: (b) => b.code,
  },
  {
    id: "dates",
    header: "In the house",
    cell: (b) => (
      <span>
        {formatRange({ from: b.placedOn, to: b.closedOn })}
        <span className="block text-xs text-fg-subtle">{n(b.days)} days</span>
      </span>
    ),
    sortValue: (b) => b.closedOn,
    csv: (b) => `${b.placedOn} to ${b.closedOn}`,
  },
  {
    id: "placed",
    header: "Placed",
    align: "right",
    cell: (b) => n(b.placed),
    sortValue: (b) => b.placed,
    csv: (b) => b.placed,
  },
  {
    id: "lost",
    header: "Died or culled",
    align: "right",
    cell: (b) => (
      <span>
        {n(b.lost)}
        {b.mortalityPct !== null && <span className="block text-xs text-fg-subtle">{b.mortalityPct}%</span>}
      </span>
    ),
    sortValue: (b) => b.mortalityPct ?? 0,
    csv: (b) => b.lost,
  },
];

/**
 * One house: what it is (capacity, floor, system, ventilation), how full it is now, the batches in
 * it and what they need, how long it has stood empty, and every batch it has held.
 */
export function HouseBoard({ detail, today, canEdit }: { detail: HouseDetail; today: string; canEdit: boolean }) {
  const { house, current, past, alerts } = detail;
  const live = current.filter((b) => b.phase !== "planned").reduce((s, b) => s + b.liveBirds, 0);
  const booked = current.filter((b) => b.phase === "planned");
  const over = detail.fullPct > 100;
  const facts = [
    SYSTEM_LABELS[house.system],
    VENTILATION_LABELS[house.ventilation],
    house.floorAreaSqm ? `${n(house.floorAreaSqm)} m²` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-fg-heading">{house.name}</h1>
            <Badge tone={STATUS_TONE[house.status]}>{STATUS_LABELS[house.status]}</Badge>
          </div>
          <p className="text-sm text-fg-muted">{facts.join(", ")}</p>
        </div>
        {canEdit && (
          <LinkButton href="/settings/houses" variant="secondary" size="sm">
            <Pencil /> Edit houses
          </LinkButton>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Birds in it" value={n(live)} hint={`Room for ${n(house.capacity)}`} />
        <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
          <p className="text-sm text-fg-muted">How full</p>
          <p className={cn("num mt-1 text-2xl font-semibold", over ? "text-danger-fg" : "text-fg")}>
            {detail.fullPct}%
          </p>
          <div
            role="meter"
            aria-label="How full"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(detail.fullPct, 100)}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle"
          >
            <div
              className={cn("h-full rounded-full", over ? "bg-danger" : "bg-brand")}
              style={{ width: `${Math.min(detail.fullPct, 100)}%` }}
            />
          </div>
          {over && <p className="mt-1 text-xs text-danger-fg">Over capacity</p>}
        </div>
        <StatCard
          label="Birds a square metre"
          value={detail.birdsPerSqm === null ? "–" : detail.birdsPerSqm.toLocaleString("en-NG")}
          hint={house.floorAreaSqm ? "On the floor area" : "Add the floor area to see it"}
        />
        <StatCard
          label="Batches it has held"
          value={n(detail.batchesEver)}
          hint={`${n(detail.birdsEver)} birds placed`}
        />
      </div>

      <BatchAlerts alerts={alerts} />

      <section aria-labelledby="in-it-now" className="space-y-3">
        <h2 id="in-it-now" className="text-base font-bold text-fg-heading">
          In it now
        </h2>
        {current.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {current.map((b) => (
              <li key={b.id}>
                <BatchCard batch={b} today={today} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Warehouse />}
            title={
              detail.empty ? `Empty for ${n(detail.empty.days)} day${detail.empty.days === 1 ? "" : "s"}` : "Empty"
            }
            description={
              detail.empty
                ? `Since ${past[0].code} left on ${day(detail.empty.since)}: time to clean and rest it before the next batch.`
                : "No batch has been placed here yet."
            }
            action={
              house.status === "active" ? (
                <LinkButton href="/batches?new=1" size="sm">
                  Place a batch
                </LinkButton>
              ) : undefined
            }
          />
        )}
        {booked.length > 0 && (
          <p className="text-sm text-fg-muted">
            {n(booked.reduce((s, b) => s + b.placed, 0))} chicks booked to arrive: they aren&apos;t counted as in it
            yet.
          </p>
        )}
      </section>

      <Panel
        title="Batches it has held"
        description="Every batch that has been through this house, latest first."
        flush
      >
        <DataTable
          label={`Batches ${house.name} has held`}
          rows={past}
          columns={PAST}
          getRowId={(b) => b.id}
          search={false}
          pageSize={10}
          initialSort={{ id: "dates", dir: "desc" }}
          empty={<p className="px-5 py-8 text-center text-sm text-fg-muted">No batch has left this house yet.</p>}
        />
      </Panel>

      {house.notes && (
        <Panel title="Notes">
          <p className="whitespace-pre-line text-sm text-fg">{house.notes}</p>
        </Panel>
      )}
    </div>
  );
}
