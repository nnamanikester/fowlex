// Safe for the browser: rules only.

import type { Role } from "@/lib/auth/permissions";

/** The cookie that remembers which farm someone is looking at: a farm's id, or ALL_FARMS. */
export const FARM_COOKIE = "fowlex_farm";
export const ALL_FARMS = "all";

/** A farm as the switcher shows it. */
export type FarmOption = { id: string; name: string; state: string };

/**
 * Who moves between farms: those who run the business (owners), keep its books (finance) and
 * manage its farms (managers). Everyone else works on their own farm.
 */
export const canSwitchFarms = (role: Role) => role === "owner" || role === "finance" || role === "manager";

/** Who sees every farm at once (the business's totals): those who answer for its money. */
export const canSeeAllFarms = (role: Role) => role === "owner" || role === "finance";

/**
 * What someone is looking at: the farm they chose, if it's one they can work on; every farm, if
 * they chose that and may; otherwise their own farm (or the business's first, if theirs is gone).
 * `farmId` is always a farm, the one new records go to when every farm is in view.
 */
export function resolveFarm(
  user: { farmId: string; role: Role },
  farms: FarmOption[],
  chosen: string | null | undefined,
): { farmId: string; allFarms: boolean } {
  const mine = farms.find((f) => f.id === user.farmId)?.id ?? farms[0]?.id ?? user.farmId;
  if (!canSwitchFarms(user.role)) return { farmId: mine, allFarms: false };
  if (chosen === ALL_FARMS && canSeeAllFarms(user.role) && farms.length > 1) return { farmId: mine, allFarms: true };
  const picked = farms.find((f) => f.id === chosen);
  return { farmId: picked?.id ?? mine, allFarms: false };
}
