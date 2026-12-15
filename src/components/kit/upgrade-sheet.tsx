import { LockKeyhole } from "lucide-react";

import { LinkButton } from "@/components/ui/button";
import { FEATURES, type FeatureKey } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

/** Where "See plans" goes: choosing and paying for a plan, on the billing page in Settings. */
export const PLANS_PAGE = "/settings/billing";

/**
 * A feature the business's plan doesn't include, said calmly in place of the page: what it does,
 * that it isn't in their plan, and the way to plans. Never an error: nothing is wrong, and anything
 * recorded with it before is kept. People who can't change the plan are told who can.
 */
export function UpgradeSheet({
  feature,
  canChangePlan = true,
  className,
}: {
  feature: FeatureKey;
  /** Owners choose the plan; everyone else is pointed to them. */
  canChangePlan?: boolean;
  className?: string;
}) {
  const { label, description } = FEATURES[feature];
  return (
    <section
      aria-labelledby={`locked-${feature}`}
      className={cn(
        "mx-auto flex max-w-lg flex-col items-center rounded-xl border border-line bg-surface px-6 py-12 text-center shadow-card",
        className,
      )}
    >
      <div
        className="mb-4 flex size-11 items-center justify-center rounded-xl bg-brand-subtle text-brand-fg"
        aria-hidden
      >
        <LockKeyhole className="size-5" />
      </div>
      <h2 id={`locked-${feature}`} className="text-lg font-bold text-fg-heading">
        {label} isn&apos;t in your plan
      </h2>
      <p className="mt-2 text-[15px] leading-6 text-fg-muted">{description}</p>
      <p className="mt-1 text-sm text-fg-subtle">
        {canChangePlan
          ? "Move to a plan that includes it, and it's here. Anything you recorded with it before is kept."
          : "Ask an owner of the business to move to a plan that includes it."}
      </p>
      {canChangePlan && (
        <LinkButton href={`${PLANS_PAGE}?feature=${feature}`} className="mt-6">
          See plans
        </LinkButton>
      )}
    </section>
  );
}
