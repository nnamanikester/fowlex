import { Skeleton } from "@/components/ui/skeleton";

/** The daily log arriving, in its own shape: the step, its bar, the question and two answers. */
export function LogSkeleton() {
  return (
    <div role="status" aria-label="Loading the daily log" className="space-y-4">
      <Skeleton className="h-3 w-12" />
      <Skeleton className="h-1.5 w-full rounded-full" />
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-[86px] w-full rounded-xl" />
      <Skeleton className="h-[86px] w-full rounded-xl" />
    </div>
  );
}
