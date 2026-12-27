import { jwtVerify, SignJWT } from "jose";

import { key } from "./key";
import { sessionCookie } from "./session";

/**
 * Proof of a password just checked, for a person in more than one business while they choose which
 * one to open (/auth/choose). It is no session: it opens no page but that one, and expires soon.
 */
export const ACCOUNT_COOKIE = "fowlex_account";
export const ACCOUNT_MINUTES = 15;

export type AccountClaims = {
  accountId: string;
  sessionVersion: number;
  /** How the password was followed up (an account token carries it to the session it opens). */
  method?: "password" | "two-step" | "passkey";
};

export async function signAccount({ accountId, sessionVersion, method }: AccountClaims) {
  return new SignJWT({ typ: "account", sv: sessionVersion, ...(method && { m: method }) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(accountId)
    .setIssuedAt()
    .setExpirationTime(`${ACCOUNT_MINUTES}m`)
    .sign(key());
}

/** The claims of a valid, unexpired account token; null for anything else (a session token too). */
export async function verifyAccount(token: string | undefined): Promise<AccountClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.typ !== "account" || !payload.sub || typeof payload.sv !== "number") return null;
    const method = payload.m === "two-step" || payload.m === "passkey" ? payload.m : undefined;
    return { accountId: payload.sub, sessionVersion: payload.sv, ...(method && { method }) };
  } catch {
    return null;
  }
}

/** The cookie that carries an account token while its person chooses a business. */
export function accountCookie(token: string) {
  return { ...sessionCookie(token), name: ACCOUNT_COOKIE, maxAge: ACCOUNT_MINUTES * 60 };
}

export const clearedAccountCookie = { ...accountCookie(""), maxAge: 0 };
