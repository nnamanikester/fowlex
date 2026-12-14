import { Suspense } from "react";
import type { Metadata } from "next";

import { YourPlan } from "./_components/your-plan";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { loadEntitlements } from "@/lib/page-data";
import { planById } from "@/lib/plans/service";

export const metadata: Metadata = { title: "Plan" };

/** The business's plan: what it includes (with anything added for it), and its limits. */
export default function PlanPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Plan />
    </Suspense>
  );
}

async function Plan() {
  const actor = await requireUser();
  const entitlements = await loadEntitlements(actor.businessId);
  const plan = entitlements.plan ? await planById(entitlements.plan.id) : null;
  return (
    <YourPlan
      plan={
        plan && {
          name: plan.name,
          monthlyKobo: plan.monthlyKobo,
          yearlyKobo: plan.yearlyKobo,
          description: plan.description,
        }
      }
      features={entitlements.features}
      extras={entitlements.extras}
      limits={entitlements.limits}
    />
  );
}
