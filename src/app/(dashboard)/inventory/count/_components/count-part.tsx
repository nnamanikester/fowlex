import { StoreCount } from "./store-count";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { countDayOf } from "@/lib/inventory/counts";
import { COUNTED_CATEGORIES, USE_OF } from "@/lib/inventory/rules";
import { checkMarginOf } from "@/lib/inventory/store-check";
import { loadItems } from "@/lib/page-data";

/**
 * Counting the store (a part, 17.5): what's counted, not measured (Phase 14): feed, shavings,
 * charcoal and the like, and any the farm logs every day too (a count then corrects the difference).
 * Drugs and vaccines are counted on their own page; eggs and chicks come and go by themselves.
 */
export async function CountPart({ user, today }: { user: CurrentUser; today: string }) {
  const [all, countDay, checkMargin] = await Promise.all([
    loadItems(user.farmId),
    countDayOf(user.farmId),
    user.role === "owner" ? checkMarginOf(user.farmId) : null,
  ]);
  const items = all
    .filter((i) => !i.archived && USE_OF[i.category] === "counted")
    // Feed first, then shavings, disinfectant, fuel…: the order people walk the store.
    .sort((a, b) => COUNTED_CATEGORIES.indexOf(a.category) - COUNTED_CATEGORIES.indexOf(b.category))
    .map(({ id, name, unit }) => ({ id, name, unit }));
  return (
    <StoreCount
      items={items}
      today={today}
      canCheck={can(user.role, "inventory.write")}
      countDay={countDay}
      checkMargin={checkMargin}
    />
  );
}
