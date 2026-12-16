import { Wrench } from "lucide-react";

import { cn } from "@/lib/utils";

const lagosTime = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  }).format(new Date(iso));

/**
 * Across the top of every page while Fowlex works on something (set on the console's Operations
 * page): what's happening and, when it's known, until when. Calm: nothing is lost.
 */
export function MaintenanceBanner({
  message,
  until,
  className,
}: {
  message: string;
  until: string | null;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label="From Fowlex"
      className={cn(
        "flex min-h-8 items-center justify-center gap-2.5 border-b border-warning-line bg-warning-subtle px-4 py-1.5 text-xs font-medium text-warning-fg",
        className,
      )}
    >
      <Wrench className="size-3.5 shrink-0" aria-hidden />
      <span>
        {message}
        {until && <span className="whitespace-nowrap"> Until {lagosTime(until)}.</span>}
      </span>
    </div>
  );
}
