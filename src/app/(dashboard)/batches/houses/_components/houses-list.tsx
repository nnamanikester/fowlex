import Link from "next/link";
import { Warehouse } from "lucide-react";

import { EmptyState, StatCardSkeleton } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import type { FarmOption } from "@/lib/farms/view";
import { STATUS_LABELS, SYSTEM_LABELS } from "@/lib/houses/rules";
import { loadHouses } from "@/lib/page-data";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString("en-NG");

/**
 * The farm's houses as cards (a part, 17.3): how full each is now and how many batches are in it;
 * each opens its page. With several farms, each card says whose it is.
 */
export async function HousesPart({ user, farms }: { user: CurrentUser; farms: FarmOption[] }) {
  const houses = (
    await Promise.all(
      farms.map(async (f) => (await loadHouses(f.id)).map((h) => ({ ...h, farm: user.allFarms ? f.name : "" }))),
    )
  ).flat();
  if (!houses.length)
    return (
      <EmptyState
        icon={<Warehouse />}
        title="No houses yet"
        description="Add the farm's houses, then place batches in them."
        action={
          can(user.role, "settings.manage") ? (
            <LinkButton href="/settings/houses" size="sm">
              Add a house
            </LinkButton>
          ) : undefined
        }
      />
    );
  return (
    <ul aria-label="Houses" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {houses.map((h) => {
        const full = Math.round((h.occupied / h.capacity) * 100);
        return (
          <li key={h.id}>
            <Link
              href={`/batches/houses/${h.id}`}
              className="focus-ring flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong active:bg-surface-subtle"
            >
              <span className="flex items-start justify-between gap-3">
                <span>
                  <span className="block text-base font-semibold text-fg-heading">{h.name}</span>
                  <span className="text-xs text-fg-subtle">
                    {[h.farm, SYSTEM_LABELS[h.system]].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {h.status !== "active" && <Badge tone="neutral">{STATUS_LABELS[h.status]}</Badge>}
              </span>
              <span className="flex items-end justify-between gap-3">
                <span>
                  <span className="num block text-2xl font-semibold text-fg">{n(h.occupied)}</span>
                  <span className="text-xs text-fg-subtle">of {n(h.capacity)} birds</span>
                </span>
                <span className="text-right text-sm text-fg-muted">
                  {h.batchCount ? `${n(h.batchCount)} batch${h.batchCount === 1 ? "" : "es"}` : "Empty"}
                </span>
              </span>
              <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                <span
                  className={cn("block h-full rounded-full", full > 100 ? "bg-danger" : "bg-brand")}
                  style={{ width: `${Math.min(full, 100)}%` }}
                />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The houses arriving: cards the same size as theirs. */
export function HousesSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => (
        <StatCardSkeleton key={i} spark={false} />
      ))}
    </div>
  );
}
