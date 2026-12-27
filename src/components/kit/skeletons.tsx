import * as React from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Placeholders the shape of what's coming, so nothing jumps when it lands: a page's header, its
 * metric cards, a card with a list, a chart, a table, a record's header and its tabs. Hidden from
 * screen readers, which hear "Loading" once.
 */
export function StatCardSkeleton({ spark = true }: { spark?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
      <div className="flex items-center gap-2">
        <Skeleton className="size-8" />
        <Skeleton className="h-4 w-28" />
      </div>
      <Skeleton className="mt-4 h-8 w-36" />
      <Skeleton className="mt-2 h-3 w-24" />
      {spark && <Skeleton className="mt-4 h-10 w-full" />}
    </div>
  );
}

export function TableSkeleton({ rows = 8, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="flex gap-4 border-b border-line bg-surface-subtle px-4 py-3">
        {Array.from({ length: columns }, (_, i) => (
          <Skeleton key={i} className={cn("h-3", i === 0 ? "w-32" : "w-20", i > 2 && "hidden sm:block")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-line px-4 py-3.5 last:border-0">
          {Array.from({ length: columns }, (_, i) => (
            <Skeleton
              key={i}
              className={cn("h-4", i === 0 ? "w-40" : "w-20", i > 0 && "ml-auto", i > 2 && "hidden sm:block")}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton({ height = 280 }: { height?: number }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-2 h-3 w-56" />
      <Skeleton className="mt-5 w-full" style={{ height }} />
    </div>
  );
}

/**
 * A whole page arriving: title, a row of cards, then a table (or a chart, for an overview). Under a
 * header already drawn, `title={false}` leaves the title out.
 */
export function PageSkeleton({
  cards = 4,
  chart = false,
  title = true,
}: {
  cards?: number;
  chart?: boolean;
  title?: boolean;
}) {
  return (
    <div role="status" aria-label="Loading" className="space-y-6">
      {title && (
        <div className="space-y-2 pb-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      )}
      {cards > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: cards }, (_, i) => (
            <StatCardSkeleton key={i} spark={chart} />
          ))}
        </div>
      )}
      {chart ? <ChartSkeleton /> : <TableSkeleton />}
    </div>
  );
}

/** A card with a title and a short list: alerts, low stock, what needs doing. */
export function ListCardSkeleton({ rows = 3, title = true }: { rows?: number; title?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      {title && (
        <div className="space-y-1.5 border-b border-line px-5 py-3.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-line px-5 py-3.5 last:border-0">
          <Skeleton className="size-8 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3 w-32 max-w-full" />
          </div>
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** A record's header arriving: its mark, its name and a line about it. */
export function DetailHeaderSkeleton() {
  return (
    <div className="flex items-center gap-4">
      <Skeleton className="size-12 shrink-0 rounded-xl" />
      <div className="min-w-0 space-y-2">
        <Skeleton className="h-7 w-56 max-w-full" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
    </div>
  );
}

/** A row of tabs arriving. */
export function TabsSkeleton({ tabs = 5 }: { tabs?: number }) {
  return (
    <div className="flex gap-6 border-b border-line pb-3">
      {Array.from({ length: tabs }, (_, i) => (
        <Skeleton key={i} className="h-4 w-16" />
      ))}
    </div>
  );
}

/** One record's page arriving: header, tabs, content and the facts rail. */
export function DetailSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-6">
      <DetailHeaderSkeleton />
      <TabsSkeleton />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <TableSkeleton rows={5} />
        <div className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-card">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-36" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
