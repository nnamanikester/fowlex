import { Badge } from "@/components/ui/badge";
import { formatNaira } from "@/lib/money";
import type { PlanView } from "@/lib/plans/service";
import { counted } from "@/lib/words";

/** ₦25,000 (no kobo when there are none). */
export const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
export const limitText = (n: number | null) => (n == null ? "Unlimited" : n.toLocaleString("en-NG"));
export const trialText = (t: PlanView["trial"]) =>
  t.on ? `${counted(t.days, "day")}, ${t.cardNeeded ? "card needed" : "no card"}` : "None";

/** A plan's state, in words: Default, Hidden, Archived. */
export function PlanBadges({ plan }: { plan: Pick<PlanView, "isDefault" | "public" | "archivedAt"> }) {
  return (
    <>
      {plan.isDefault && <Badge tone="info">Default</Badge>}
      {plan.archivedAt ? <Badge tone="danger">Archived</Badge> : !plan.public && <Badge>Hidden</Badge>}
    </>
  );
}
