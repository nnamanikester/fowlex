// Safe for the browser: rules only.

import type { Role } from "@/lib/auth/permissions";

/** The cookie that remembers which farm someone is looking at: a farm's id, or ALL_FARMS. */
export const FARM_COOKIE = "fowlex_farm";
export const ALL_FARMS = "all";

/**
 * Where someone works who has no farm to work on (a customer, or someone whose farms have all
 * closed): an id that is no farm's, so their farm's lists are empty and nothing can be written to
 * it (the data layer refuses records on it).
 */
export const NO_FARM = "000000000000000000000000";

/** A farm as the switcher shows it. */
export type FarmOption = { id: string; name: string; state: string };

/**
 * The farms a member of a business works on, with the same role on each: every working farm of the
 * business (new ones included, without anyone adding them), or the ones chosen for them.
 */
export type FarmAccess = { allFarms: boolean; farmIds: string[] };

/** Their farms, of the business's working farms (oldest first). */
export const farmsWithin = (access: FarmAccess, farms: FarmOption[]) =>
  access.allFarms ? farms : farms.filter((f) => access.farmIds.includes(f.id));

/**
 * Who sees every farm at once (the business's totals): those who answer for its money (owners and
 * finance), when every farm is theirs.
 */
export const canSeeAllFarms = (role: Role, access: FarmAccess) =>
  (role === "owner" || role === "finance") && access.allFarms;

/** How someone's farms read on the team page: "All farms", or their names. */
export function describeAccess(access: FarmAccess, farms: FarmOption[]) {
  if (access.allFarms) return "All farms";
  const names = farmsWithin(access, farms).map((f) => f.name);
  return names.length ? names.join(", ") : "No farm";
}

export type FarmView = {
  /** The farm new records go to; NO_FARM when they have none. */
  farmId: string;
  /** Looking at every farm of the business at once. */
  allFarms: boolean;
  /** They have no working farm (a customer, or their farms have closed). */
  noFarm: boolean;
};

/**
 * What someone is looking at: the farm they chose, if it's one of theirs; every farm, if they chose
 * that and may. Otherwise (nothing chosen yet, or a farm that has since closed) the whole business
 * for those who may see it, and the first of their farms for everyone else. `farmId` is always one
 * of their farms (the one new records go to when every farm is in view and nothing says which), or
 * NO_FARM when they have none: never a farm they don't work on.
 */
export function resolveFarm(
  user: { role: Role; access: FarmAccess },
  farms: FarmOption[],
  chosen: string | null | undefined,
): FarmView {
  const mine = farmsWithin(user.access, farms);
  if (!mine.length) return { farmId: NO_FARM, allFarms: false, noFarm: true };
  const first = mine[0].id;
  const picked = mine.find((f) => f.id === chosen);
  if (picked) return { farmId: picked.id, allFarms: false, noFarm: false };
  // The whole business first, for those who answer for it.
  if (canSeeAllFarms(user.role, user.access) && mine.length > 1)
    return { farmId: first, allFarms: true, noFarm: false };
  return { farmId: first, allFarms: false, noFarm: false };
}

/**
 * The farm a farm record is written to while every farm is in view: the one chosen (in a form, or
 * by the record it belongs to), which must be one of theirs. Undefined when it isn't.
 */
export const ownFarm = (mine: FarmOption[], chosen: unknown) =>
  typeof chosen === "string" ? mine.find((f) => f.id === chosen) : undefined;

/** The header a request names the farm it's for with, while every farm is in view. */
export const FARM_HEADER = "x-fowlex-farm";
