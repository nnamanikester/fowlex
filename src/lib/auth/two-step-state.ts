import type { Types } from "mongoose";

import type { Role } from "./permissions";
import { PasskeyModel } from "@/models/passkey";

/**
 * Who must use two-step sign-in, and where someone stands: kept apart from two-step.ts (which uses
 * the route guard) so the signed-in person's lookup (current-user.ts) can read it without a cycle.
 *
 * Owners and finance (anyone who can move money) must have it. Someone without it is asked at
 * sign-in, calmly, and may say "Not now" for GRACE_DAYS; after that the app asks until it's done.
 */
export const TWO_STEP_ROLES: readonly Role[] = ["owner", "finance"];
export const GRACE_DAYS = 7;

/** The cookie that keeps the two-step prompt away for a day after "Not now". */
export const LATER_COOKIE = "fowlex_two_step_later";

export const requiresTwoStep = (role: Role) => TWO_STEP_ROLES.includes(role);

/**
 * Where someone who must use two-step stands: "grace" while they may still say "Not now" (until
 * `until`, or not yet asked), "due" once that's over. Null for anyone it doesn't apply to.
 */
export async function twoStepDue(
  account: { _id: Types.ObjectId; totpEnabledAt?: Date | null; twoStepGraceUntil?: Date | null },
  role: Role,
  now = new Date(),
): Promise<{ state: "grace" | "due"; until: Date | null } | null> {
  if (!requiresTwoStep(role) || account.totpEnabledAt) return null;
  if (await PasskeyModel.exists({ ownerType: "account", ownerId: account._id })) return null;
  const until = account.twoStepGraceUntil ?? null;
  return { state: until && until <= now ? "due" : "grace", until };
}
