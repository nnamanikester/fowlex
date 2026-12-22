import { connection } from "next/server";

import type { FeatureKey } from "@/lib/plans/features";
import { plansWith } from "@/lib/site/plan-cards";
import { pricingPlans } from "@/lib/site/pricing";

/** Which plans include a job, from the plans as the console has them: "In every plan" or "On Growth and Pro". */
export async function PlansWith({ features }: { features: FeatureKey[] }) {
  await connection();
  const { plans } = await pricingPlans();
  const text = plansWith(plans, features);
  return text ? <p className="s-plans-with">{text}</p> : null;
}
