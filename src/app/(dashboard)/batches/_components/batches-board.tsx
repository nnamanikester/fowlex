"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bird, CalendarPlus, PackageCheck, Plus, Search, Warehouse, ChartColumn } from "lucide-react";
import { toast } from "sonner";

import { BatchSheet } from "./batch-sheet";
import type { BatchInput } from "@/lib/batches/rules";
import { ChicksFlow, type Hatchery } from "./chicks-flow";
import { PickUpFlow } from "./pickup-flow";
import { FarmFilter, farmNameOf, useShowsFarms } from "@/components/farm-choice";
import { EmptyState, Fab, Panel } from "@/components/kit";
import { OnThisPhone } from "@/components/offline/on-this-phone";
import { batchesOnPhone, onPhoneWords } from "@/lib/batches/on-phone";
import { useOutbox } from "@/lib/offline/outbox";
import { OnFarm } from "@/components/on-farm";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { formatAge, layerTimeline, type Phase, stageLabel } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import { formatRange } from "@/lib/dates";
import type { HouseView } from "@/lib/houses/service";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";

/** A farm record, with the farm it's on when several farms are listed together. */
export type Farmed<T> = T & { farmId?: string };

export const PHASE_TONE: Record<Phase, BadgeTone> = {
  planned: "info",
  active: "success",
  selling: "warning",
  closed: "neutral",
};

type Filter = "farm" | "closed" | "all";
const n = (x: number) => x.toLocaleString("en-NG");

/** Every batch as a card, filtered to the ones on the farm by default. New batches open in a sheet. */
export function BatchesBoard({
  batches,
  houses,
  today,
  canWrite,
  canManageHouses,
  hatcheries = [],
  canPay = false,
  alerts,
}: {
  canPay?: boolean;
  /** What the batch pages warn about, across every batch: under the buttons, above the batches. */
  alerts?: React.ReactNode;
  /** Every farm in view's batches; each says its farm while every farm is in view. */
  batches: Farmed<BatchView>[];
  houses: Farmed<HouseView>[];
  today: string;
  canWrite: boolean;
  canManageHouses: boolean;
  hatcheries?: Hatchery[];
}) {
  const { farms, allFarms } = useWorkspace();
  // Every farm in view: each card says whose it is.
  const showsFarms = useShowsFarms() && allFarms;
  const [farm, setFarm] = React.useState("");
  const farmOf = (b: Farmed<BatchView>) => (showsFarms && b.farmId ? farmNameOf(farms, b.farmId) : undefined);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [filter, setFilter] = React.useState<Filter>("farm");
  const [query, setQuery] = React.useState("");
  const creating = canWrite && params.get("new") === "1";
  const booking = canWrite && params.get("book") === "1";
  const pickingUp = canWrite ? batches.find((b) => b.id === params.get("pickup")) : undefined;

  // Which sheet is open lives in the address. With no signal, the address changes in place: asking
  // the server for the page would fail and lose it (closing chicks saved on the phone, say).
  const go = (query: string) => {
    const to = query ? `${pathname}?${query}` : pathname;
    if (typeof navigator !== "undefined" && navigator.onLine === false) window.history.replaceState(null, "", to);
    else router.replace(to, { scroll: false });
  };
  const [full, setFull] = React.useState<Partial<BatchInput> | null>(null);
  // The latest batch: new chicks start from its kind, hatchery, price, breed and targets.
  const last = [...batches].sort((a, b) => b.placedOn.localeCompare(a.placedOn))[0] ?? null;
  const setCreating = (open: boolean) => go(open ? "new=1" : "");

  // Booked chicks waiting to be picked up, soonest first, above the rest.
  const toPickUp = inFarm(batches, farm)
    .filter((b) => b.phase === "planned")
    .sort((a, b) => a.placedOn.localeCompare(b.placedOn));
  const listed = inFarm(batches, farm);
  const onFarm = listed.filter((b) => b.phase !== "closed" && b.phase !== "planned");
  const closed = listed.filter((b) => b.phase === "closed");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (filter === "farm" ? onFarm : filter === "closed" ? closed : listed)
    .filter((b) => words.every((w) => `${b.code} ${b.houseName} ${b.breed}`.toLowerCase().includes(w)))
    // Planned first (soonest arrival), then the youngest birds.
    .sort((a, b) => Number(b.phase === "planned") - Number(a.phase === "planned") || a.ageDays - b.ageDays);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 lg:-mt-14 lg:mb-6 lg:justify-end">
        {canWrite && (
          <>
            <Button onClick={() => go("book=1")}>
              <CalendarPlus /> Book chicks
            </Button>
            <Button changes variant="secondary" onClick={() => setCreating(true)}>
              <Plus /> Chicks already here
            </Button>
          </>
        )}
        {/* Every batch side by side, and all of them together as one. */}
        {batches.some((b) => b.phase !== "planned") && (
          <LinkButton href="/batches/compare" variant="secondary">
            <ChartColumn /> How they&apos;re doing
          </LinkButton>
        )}
        {/* Every house, how full it is and what's in it. */}
        <LinkButton href="/batches/houses" variant="secondary">
          <Warehouse /> Houses
        </LinkButton>
      </div>
      {alerts}

      <WaitingBatches today={today} houses={houses} />

      {toPickUp.length > 0 && (
        <section aria-labelledby="to-pick-up" className="space-y-2">
          <h2 id="to-pick-up" className="text-sm font-semibold text-fg">
            To pick up
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {toPickUp.map((b) => (
              <li key={b.id}>
                <OnFarm farmId={b.farmId ?? null}>
                  <BookedCard
                    batch={b}
                    farm={farmOf(b)}
                    today={today}
                    canWrite={canWrite}
                    onPickUp={() => go(`pickup=${b.id}`)}
                  />
                </OnFarm>
              </li>
            ))}
          </ul>
        </section>
      )}

      {batches.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "farm", label: `In the houses (${onFarm.length})` },
              { value: "closed", label: `Closed (${closed.length})` },
              { value: "all", label: "All" },
            ]}
          />
          {allFarms && <FarmFilter value={farm} onChange={setFarm} />}
          <label className="relative flex-1 sm:max-w-xs">
            <span className="sr-only">Search batches</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Code, house or breed"
              className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-[16px] text-fg shadow-button placeholder:text-fg-subtle focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 sm:h-9 sm:text-sm"
            />
          </label>
        </div>
      )}

      {batches.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Bird />}
            title="No batches yet"
            description="A batch is one group of chicks, from booking them to selling the birds. Book your next chicks to start."
            action={
              canWrite ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" onClick={() => go("book=1")}>
                    <CalendarPlus /> Book chicks
                  </Button>
                  <Button changes size="sm" variant="secondary" onClick={() => setCreating(true)}>
                    <Plus /> Chicks already here
                  </Button>
                </div>
              ) : undefined
            }
          />
        </Panel>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-fg-muted">
          {words.length ? <>Nothing matches &ldquo;{query}&rdquo;.</> : "No batches here."}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((b) => (
            <li key={b.id}>
              <OnFarm farmId={b.farmId ?? null}>
                <BatchCard batch={b} today={today} farm={farmOf(b)} />
              </OnFarm>
            </li>
          ))}
        </ul>
      )}

      {canWrite && <Fab label="Book chicks" icon={<CalendarPlus />} onClick={() => go("book=1")} />}
      {(booking || creating) && (
        <ChicksFlow
          key={booking ? "book" : "place"}
          mode={booking ? "book" : "place"}
          houses={houses}
          hatcheries={hatcheries}
          last={last}
          today={today}
          canPay={canPay}
          canManageHouses={canManageHouses}
          onClose={() => go("")}
          onFull={(defaults) => {
            setFull(defaults);
            go("");
          }}
        />
      )}
      {pickingUp && (
        // Picked up into a house on the batch's own farm, and sent to that farm.
        <OnFarm farmId={pickingUp.farmId ?? null}>
          <PickUpFlow
            key={pickingUp.id}
            batch={pickingUp}
            houses={pickingUp.farmId ? houses.filter((h) => h.farmId === pickingUp.farmId) : houses}
            today={today}
            onClose={() => go("")}
          />
        </OnFarm>
      )}

      {/* The full form, for what the flow doesn't ask: a breeder flock with cocks. */}
      <BatchSheet
        open={!!full}
        defaults={full ?? undefined}
        onClose={() => setFull(null)}
        houses={houses}
        today={today}
        canManageHouses={canManageHouses}
        hatcheries={hatcheries}
        onSaved={(batch) => {
          setFull(null);
          toast.success(`${batch.code} placed: ${n(batch.placed)} birds in ${batch.houseName}.`);
          router.refresh();
        }}
      />
    </div>
  );
}

/** Only one farm's, when a farm is chosen in the filter. */
const inFarm = <T extends { farmId?: string }>(rows: T[], farm: string) =>
  farm ? rows.filter((r) => r.farmId === farm) : rows;

/** A batch as a card: its code, house and breed, stage, age and birds; it opens the batch. */
export function BatchCard({ batch: b, today, farm }: { batch: BatchView; today: string; farm?: string }) {
  const layer = b.type === "layer" ? layerTimeline(b, today) : null;
  const progress = layer ? layer.progress : Math.max(0, Math.min(1, b.ageDays / b.targetSellAgeDays));
  const daysLeft = b.targetSellAgeDays - b.ageDays;
  return (
    <Link
      href={`/batches/${b.id}`}
      className="focus-ring flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong active:bg-surface-subtle"
    >
      <span className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-mono text-base font-semibold text-fg-heading">{b.code}</span>
          <span className="text-xs text-fg-subtle">{[farm, b.houseName, b.breed].filter(Boolean).join(" · ")}</span>
        </span>
        <Badge tone={PHASE_TONE[b.phase]}>{stageLabel(b, today)}</Badge>
      </span>

      {b.phase === "planned" ? (
        <span className="text-sm text-fg">
          Arrives {formatRange({ from: b.placedOn, to: b.placedOn })} ·{" "}
          <span className="num font-semibold">{n(b.placed)}</span> chicks
        </span>
      ) : (
        <span className="flex items-end justify-between gap-3">
          <span>
            <span className="block text-2xl font-semibold text-fg">{formatAge(b.ageDays).split(" · ")[0]}</span>
            <span className="text-xs text-fg-subtle">{formatAge(b.ageDays).split(" · ")[1]}</span>
          </span>
          <span className="text-right">
            <span className="num block text-lg font-semibold text-fg">{n(b.liveBirds)}</span>
            <span className="text-xs text-fg-subtle">birds</span>
          </span>
        </span>
      )}

      {b.phase !== "planned" && b.phase !== "closed" && (
        <span className="space-y-1">
          <span className="block h-1.5 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
            <span
              className={cn(
                "block h-full rounded-full",
                (layer ? layer.stage === "spent" : daysLeft <= 0) ? "bg-warning" : "bg-brand",
              )}
              style={{ width: `${progress * 100}%` }}
            />
          </span>
          <span className="block text-xs text-fg-muted">
            {layer
              ? layer.text
              : daysLeft > 0
                ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} to target (${b.targetSellAgeDays} days)`
                : `Target age reached${daysLeft < 0 ? ` ${-daysLeft} day${daysLeft === -1 ? "" : "s"} ago` : " today"}`}
          </span>
        </span>
      )}
      {b.phase === "closed" && b.closedOn && (
        <span className="text-xs text-fg-subtle">Closed {formatRange({ from: b.closedOn, to: b.closedOn })}</span>
      )}
    </Link>
  );
}

/** Booked chicks: when to collect them, how many, and one tap when they're picked up. */
function BookedCard({
  batch: b,
  farm,
  today,
  canWrite,
  onPickUp,
}: {
  batch: BatchView;
  farm?: string;
  today: string;
  canWrite: boolean;
  onPickUp: () => void;
}) {
  const due = b.placedOn <= today;
  const when =
    b.placedOn === today
      ? "today"
      : b.placedOn < today
        ? `since ${formatRange({ from: b.placedOn, to: b.placedOn })}`
        : new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(
            new Date(`${b.placedOn}T00:00:00Z`),
          );
  return (
    <div
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border bg-surface p-4 shadow-card",
        due ? "border-brand" : "border-line",
      )}
    >
      <Link href={`/batches/${b.id}`} className="focus-ring flex items-start justify-between gap-2 rounded-md">
        <span>
          <span className="block font-mono text-base font-semibold text-fg-heading">{b.code}</span>
          <span className="text-xs text-fg-subtle">
            {[b.supplierName, b.houseName].filter(Boolean).join(" → ")}
            {farm && ` · ${farm}`}
          </span>
        </span>
        <Badge tone="info">Booked</Badge>
      </Link>
      <span className="text-sm text-fg">
        <span className="num font-semibold">{n(b.bookedChicks ?? b.placed)}</span> chicks · pick up{" "}
        <span className={cn("font-semibold", due && "text-brand-fg")}>{when}</span>
      </span>
      {canWrite && (
        <Button changes variant={due ? "primary" : "secondary"} onClick={onPickUp} className="mt-auto">
          <PackageCheck /> Chicks picked up
        </Button>
      )}
    </div>
  );
}

/**
 * Batches placed or booked on this phone with no signal: listed first, saying their number comes
 * when they send (docs/offline.md, "Batches and houses").
 */
function WaitingBatches({ today, houses }: { today: string; houses: HouseView[] }) {
  const { queued } = useOutbox();
  const waiting = batchesOnPhone(queued, houses, today);
  if (!waiting.length) return null;
  return (
    <section aria-labelledby="on-this-phone" className="space-y-2">
      <h2 id="on-this-phone" className="text-sm font-semibold text-fg">
        On this phone
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {waiting.map((b) => (
          <li
            key={b.queued}
            className="space-y-2 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-fg"
          >
            <p className="font-semibold">{onPhoneWords(b, today)}</p>
            <p className="text-fg-muted">
              {b.placed.toLocaleString("en-NG")} chicks{b.breed ? `, ${b.breed}` : ""}
            </p>
            <OnThisPhone />
          </li>
        ))}
      </ul>
    </section>
  );
}
