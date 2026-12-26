import { jwtVerify, SignJWT } from "jose";

import { type AccountClaims } from "./account";
import { key } from "./key";
import { SESSION_DAYS, sessionCookie } from "./session";

/**
 * Someone who signed up and hasn't made their business yet (src/lib/onboarding): it opens sign-up's
 * own screens and nothing else, for as long as a session would last, so they can come back to it.
 * Once the business is made it gives way to a session.
 */
export const SIGNUP_COOKIE = "fowlex_signup";

export async function signSignup({ accountId, sessionVersion }: AccountClaims) {
  return new SignJWT({ typ: "signup", sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(accountId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(key());
}

/** The claims of a valid, unexpired sign-up token; null for anything else. */
export async function verifySignup(token: string | undefined): Promise<AccountClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.typ !== "signup" || !payload.sub || typeof payload.sv !== "number") return null;
    return { accountId: payload.sub, sessionVersion: payload.sv };
  } catch {
    return null;
  }
}

/** The cookie that carries a sign-up token while the business isn't made yet. */
export function signupCookie(token: string) {
  return { ...sessionCookie(token), name: SIGNUP_COOKIE };
}

export const clearedSignupCookie = { ...signupCookie(""), maxAge: 0 };
