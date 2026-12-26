import { jwtVerify, SignJWT } from "jose";

import { ROLES, type Role } from "../permissions";

import { key } from "./key";

/**
 * The session token: a JWT signed with JWT_SECRET (HS256) in an httpOnly cookie. It says which
 * membership (one person in one business), whose account, and which session versions; the server
 * still checks both in the database on every page, so a password reset (the account's version)
 * or a membership turned off or changed (the membership's) ends its sessions at once. Kept free of
 * database and server-only imports so the proxy can check it too.
 */
export const SESSION_COOKIE = "fowlex_session";
export const SESSION_DAYS = 7;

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
