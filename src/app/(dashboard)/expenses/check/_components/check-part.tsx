import { MoneyCheck } from "./money-check";
import { findGaps } from "@/lib/money-check/service";
import { loadCategories } from "@/lib/page-data";
import type { CurrentUser } from "@/lib/auth/current-user";

/** What cost money but isn't in spending yet (a part, 17.8). */
export async function CheckPart({ user, now }: { user: CurrentUser; now: string }) {
  const [gaps, categories] = await Promise.all([findGaps(user), loadCategories(user.businessId)]);
  return (
    <MoneyCheck
      gaps={gaps}
      today={now}
      categories={categories.filter((c) => !c.archived).map((c) => ({ key: c.key, name: c.name }))}
    />
  );
}
