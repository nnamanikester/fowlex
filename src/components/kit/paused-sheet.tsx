import { PauseCircle } from "lucide-react";

import { FEATURES, type FeatureKey } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

/**
 * A feature Fowlex has paused for every business (Settings → Features), said calmly in place of
 * the page: that it's paused for now, that nothing recorded is lost, and that it comes back as it
 * was. No way to plans: upgrading wouldn't help.
 */
export function PausedSheet({ feature, className }: { feature: FeatureKey; className?: string }) {
  const { label } = FEATURES[feature];
  return (
    <section
      aria-labelledby={`paused-${feature}`}
      className={cn(
        "mx-auto flex max-w-lg flex-col items-center rounded-xl border border-line bg-surface px-6 py-12 text-center shadow-card",
        className,
      )}
    >
      <div
        className="mb-4 flex size-11 items-center justify-center rounded-xl bg-surface-subtle text-fg-muted"
        aria-hidden
      >
        <PauseCircle className="size-5" />
      </div>
      <h2 id={`paused-${feature}`} className="text-lg font-bold text-fg-heading">
        Paused by Fowlex for now
      </h2>
      <p className="mt-2 text-[15px] leading-6 text-fg-muted">
        {label} is paused for every business for a while. Your records are safe.
      </p>
      <p className="mt-1 text-sm text-fg-subtle">
        It comes back as it was, with everything you recorded. There&apos;s nothing you need to do.
      </p>
    </section>
  );
}
