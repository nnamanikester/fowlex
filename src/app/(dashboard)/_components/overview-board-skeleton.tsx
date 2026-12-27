import { ChartSkeleton, ListCardSkeleton, StatCardSkeleton } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";

/** The money board arriving, in its own shape: the period, the money cards, the counts, the charts and the batches. */
export function OverviewBoardSkeleton() {
  return (
    <div role="status" aria-label="Loading the money board" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-11 w-44 rounded-xl" />
        <Skeleton className="h-11 w-36 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <StatCardSkeleton key={i} />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-xl border border-line bg-surface p-5 shadow-card">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-2 h-8 w-28" />
            <Skeleton className="mt-2 h-3 w-20" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartSkeleton height={300} />
        <ChartSkeleton height={300} />
      </div>
      <ListCardSkeleton rows={2} />
    </div>
  );
}
