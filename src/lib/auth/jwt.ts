import { jwtVerify, SignJWT } from "jose";

import { ROLES, type Role } from "./permissions";

/**
 * The session token: a JWT signed with JWT_SECRET (HS256) in an httpOnly cookie. It says which
 * membership (one person in one business), whose account, and which session versions; the server
 * still checks both in the database on every page, so a password reset (the account's version)
 * or a membership turned off or changed (the membership's) ends its sessions at once. Kept free of
 * database and server-only imports so the proxy can check it too.
 */
export const SESSION_COOKIE = "fowlex_session";
export const SESSION_DAYS = 7;

/**
 * Proof of a password just checked, for a person in more than one business while they choose which
 * one to open (/auth/choose). It is no session: it opens no page but that one, and expires soon.
 */
export const ACCOUNT_COOKIE = "fowlex_account";
export const ACCOUNT_MINUTES = 15;

export type SessionClaims = {
  /** The membership: the person in this business. */
  userId: string;
  /** Their account. Missing from sessions made before accounts (then it's the membership's). */
  accountId?: string;
  /** The account's session version. */
  sessionVersion: number;
  /** The membership's session version (the account's, for sessions made before accounts). */
  memberVersion: number;
  role: Role;
  /**
   * A visit by Fowlex's support (src/lib/admin/impersonate.ts): its id, and whether it may only
   * read. Such a session ends with the visit, an hour at most.
   */
  visit?: { id: string; readOnly: boolean };
  /** The signed-in device (DeviceSession): signing it out ends this session. Missing on older sessions. */
  sessionId?: string;
};

/**
 * Someone who signed up and hasn't made their business yet (src/lib/onboarding): it opens sign-up's
 * own screens and nothing else, for as long as a session would last, so they can come back to it.
 * Once the business is made it gives way to a session.
 */
export const SIGNUP_COOKIE = "fowlex_signup";

export type AccountClaims = {
  accountId: string;
  sessionVersion: number;
  /** How the password was followed up (an account token carries it to the session it opens). */
  method?: "password" | "two-step" | "passkey";
};

function key() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("JWT_SECRET must be set to at least 32 characters (openssl rand -base64 48).");
  return new TextEncoder().encode(secret);
}

export async function signSession(
  { userId, accountId, sessionVersion, memberVersion, role, visit, sessionId }: SessionClaims,
  { expiresAt }: { expiresAt?: Date } = {},
) {
  return new SignJWT({
    sv: sessionVersion,
    mv: memberVersion,
    role,
    ...(accountId && { acc: accountId }),
    ...(visit && { vis: { id: visit.id, ro: visit.readOnly } }),
    ...(sessionId && { sid: sessionId }),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(expiresAt ? Math.floor(expiresAt.getTime() / 1000) : `${SESSION_DAYS}d`)
    .sign(key());
}

/** The claims of a valid, unexpired session token; null for anything else (an account token too). */
export async function verifySession(token: string | undefined): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    const role = payload.role as Role;
    if (payload.typ !== undefined || !payload.sub || typeof payload.sv !== "number" || !ROLES.includes(role))
      return null;
    const memberVersion = typeof payload.mv === "number" ? payload.mv : payload.sv;
    const accountId = typeof payload.acc === "string" ? payload.acc : undefined;
    const vis = payload.vis as { id?: unknown; ro?: unknown } | undefined;
    const visit = vis && typeof vis.id === "string" ? { id: vis.id, readOnly: vis.ro !== false } : undefined;
    const sessionId = typeof payload.sid === "string" ? payload.sid : undefined;
    return {
      userId: payload.sub,
      ...(accountId && { accountId }),
      sessionVersion: payload.sv,
      memberVersion,
      role,
      ...(visit && { visit }),
      ...(sessionId && { sessionId }),
    };
  } catch {
    return null;
  }
}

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

/** How long a link that opens a support visit works for: long enough to click. */
export const VISIT_LINK_MINUTES = 2;

/** The link that opens a support visit in the app: names the visit, and works once, briefly. */
export async function signVisitLink(visitId: string) {
  return new SignJWT({ typ: "visit" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(visitId)
    .setIssuedAt()
    .setExpirationTime(`${VISIT_LINK_MINUTES}m`)
    .sign(key());
}

/** The visit a valid, unexpired visit link names; null for anything else. */
export async function verifyVisitLink(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    return payload.typ === "visit" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

/** The cookie that carries the token: unreadable by scripts, HTTPS-only in production. */
export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  };
}

export const clearedSessionCookie = { ...sessionCookie(""), maxAge: 0 };

/** The cookie that carries an account token while its person chooses a business. */
export function accountCookie(token: string) {
  return { ...sessionCookie(token), name: ACCOUNT_COOKIE, maxAge: ACCOUNT_MINUTES * 60 };
}

export const clearedAccountCookie = { ...accountCookie(""), maxAge: 0 };

/** The cookie that carries a sign-up token while the business isn't made yet. */
export function signupCookie(token: string) {
  return { ...sessionCookie(token), name: SIGNUP_COOKIE };
}

export const clearedSignupCookie = { ...signupCookie(""), maxAge: 0 };
