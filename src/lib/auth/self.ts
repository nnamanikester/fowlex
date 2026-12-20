import "server-only";

import type { CurrentUser } from "./current-user";
import { devicesOf } from "./devices";
import { HttpError, requireSession } from "./guard";
import { confirmPassword, methodsOf, passkeyList, requiresTwoStep } from "./two-step";
import { count1, ensureUnder, ipOf, RULES } from "@/lib/rate-limit";

/**
 * The signed-in person, for changes to their own sign-in (two-step, passkeys, devices). Never on
 * a support visit: Fowlex's staff looking as someone can't change how they sign in.
 */
export async function requireSelf(): Promise<CurrentUser> {
  const user = await requireSession();
  if (user.visit)
    throw new HttpError(403, "visit_not_allowed", "Only the person themselves can change how they sign in.");
  return user;
}

/**
 * Their password again, before a change that weakens or replaces how they sign in. Wrong ones
 * count with wrong sign-in passwords from the same address.
 */
export async function reauthenticate(request: Request, user: CurrentUser, password: unknown) {
  const ip = ipOf(request);
  await ensureUnder(RULES.signInIp, ip);
  try {
    await confirmPassword(user.accountId, password);
  } catch (error) {
    await count1(RULES.signInIp, ip);
    throw error;
  }
}

/** Everything the Security page shows: two-step, each method, and the signed-in devices. */
export async function securityOf(user: CurrentUser) {
  const [methods, passkeys, devices] = await Promise.all([
    methodsOf(user.accountId),
    passkeyList(user.accountId),
    devicesOf(user.accountId, user.sessionId),
  ]);
  return {
    required: requiresTwoStep(user.role),
    on: methods.authenticator || methods.passkeys > 0,
    due: user.twoStep ?? null,
    graceUntil: user.twoStepUntil ?? null,
    authenticator: methods.authenticator,
    passkeys,
    backupCodesLeft: methods.backupCodesLeft,
    devices,
  };
}
export type Security = Awaited<ReturnType<typeof securityOf>>;
