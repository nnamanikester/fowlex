import { jwtVerify, SignJWT } from "jose";

import { type AccountClaims } from "./account";
import { key } from "./key";
import { sessionCookie } from "./session";

/**
 * Proof of a password just checked, for someone with two-step sign-in on, while they give their
 * second step (/auth/two-step): a code, a backup code or a passkey. It opens nothing else, and
 * expires in ten minutes.
 */
export const TWO_STEP_COOKIE = "fowlex_two_step";
export const TWO_STEP_MINUTES = 10;

export async function signTwoStep({ accountId, sessionVersion }: AccountClaims) {
  return new SignJWT({ typ: "two-step", sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(accountId)
    .setIssuedAt()
    .setExpirationTime(`${TWO_STEP_MINUTES}m`)
    .sign(key());
}

/** The claims of a valid, unexpired two-step token; null for anything else. */
export async function verifyTwoStep(token: string | undefined): Promise<AccountClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.typ !== "two-step" || !payload.sub || typeof payload.sv !== "number") return null;
    return { accountId: payload.sub, sessionVersion: payload.sv };
  } catch {
    return null;
  }
}

export function twoStepCookie(token: string) {
  return { ...sessionCookie(token), name: TWO_STEP_COOKIE, maxAge: TWO_STEP_MINUTES * 60 };
}

export const clearedTwoStepCookie = { ...twoStepCookie(""), maxAge: 0 };
