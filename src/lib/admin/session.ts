import { jwtVerify, SignJWT } from "jose";

/**
 * The admin console's own session, apart from the business app's in every way: its own cookie
 * names, its own signing key (derived from JWT_SECRET, so a business session can never pass as an
 * admin one or the other way round), its own claims, and host-only cookies on admin.fowlex.com
 * (never a Domain, so app.fowlex.com never sees them). Kept free of database and server-only
 * imports so the proxy can check it too.
 *
 * A session lasts at most 8 hours from signing in, and ends after 30 minutes without a request.
 * Ticking "Keep me signed in" makes it last 30 days on that device instead (the authenticator code
 * is still asked at sign-in, and again for money and other risky changes). Every request refreshes
 * it (see `refreshDue`); the guard still checks the person in the database each time, so turning
 * someone off ends their session at once.
 */
export const ADMIN_COOKIE = "fowlex_admin";
/** Proof of a password just checked, while the person gives their code (or enrols an authenticator). */
export const ADMIN_PENDING_COOKIE = "fowlex_admin_pending";

export const ADMIN_IDLE_MINUTES = 30;
export const ADMIN_MAX_HOURS = 8;
export const ADMIN_PENDING_MINUTES = 10;
/** "Keep me signed in": the session lasts this long on that device, idle or not. */
export const ADMIN_REMEMBER_DAYS = 30;
/** A session is re-signed (its idle clock reset) at most once a minute. */
export const REFRESH_AFTER_SECONDS = 60;

const AUDIENCE = "fowlex-admin";

export type AdminClaims = {
  adminId: string;
  sessionVersion: number;
  /** When they signed in (seconds): the session ends 8 hours on, whatever. */
  authTime: number;
  /** When the token was made (seconds): the session ends 30 idle minutes on. */
  issuedAt: number;
  /** "Keep me signed in" was ticked: 30 days, idle or not. */
  remember: boolean;
  /** The signed-in device (DeviceSession): signing it out ends this session. Missing on older ones. */
  sessionId?: string;
};

/** What happens after the password: give a code, or set up an authenticator first. */
export type PendingStage = "code" | "enrol";
export type PendingClaims = { adminId: string; sessionVersion: number; stage: PendingStage; remember?: boolean };

function key() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("JWT_SECRET must be set to at least 32 characters (openssl rand -base64 48).");
  // Its own key: a token signed for the app fails here even before its claims are read.
  return new TextEncoder().encode(`fowlex-admin:${secret}`);
}

const seconds = (now: Date | number) => Math.floor(Number(now) / 1000);

/** How long a session may sit idle, and how long it may last at all (seconds). */
function limits(remember: boolean) {
  const remembered = ADMIN_REMEMBER_DAYS * 86_400;
  return remember
    ? { idle: remembered, max: remembered }
    : { idle: ADMIN_IDLE_MINUTES * 60, max: ADMIN_MAX_HOURS * 3600 };
}

/** True on the admin console's host (admin.fowlex.com, admin.localhost:3000), whatever the port. */
export function isAdminHost(host: string | null | undefined): boolean {
  const name = (host ?? "").toLowerCase().replace(/:\d+$/, "");
  return name.startsWith("admin.");
}

export async function signAdminSession(
  {
    adminId,
    sessionVersion,
    authTime,
    remember = false,
    sessionId,
  }: Pick<AdminClaims, "adminId" | "sessionVersion" | "authTime"> & { remember?: boolean; sessionId?: string },
  now: Date | number = Date.now(),
) {
  const iat = seconds(now);
  const { idle, max } = limits(remember);
  const exp = Math.min(iat + idle, authTime + max);
  return new SignJWT({
    typ: "admin",
    sv: sessionVersion,
    ats: authTime,
    ...(remember && { rem: true }),
    ...(sessionId && { sid: sessionId }),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(adminId)
    .setAudience(AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(key());
}

/**
 * The claims of a valid admin session: signed by us, not idle 30 minutes, not 8 hours old (30 days
 * for either when remembered). Else null.
 */
export async function verifyAdminSession(
  token: string | undefined,
  now: Date | number = Date.now(),
): Promise<AdminClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), {
      algorithms: ["HS256"],
      audience: AUDIENCE,
      currentDate: new Date(now),
    });
    const { sub, sv, ats, iat } = payload;
    if (payload.typ !== "admin" || !sub || typeof sv !== "number" || typeof ats !== "number" || typeof iat !== "number")
      return null;
    const remember = payload.rem === true;
    const { idle, max } = limits(remember);
    const at = seconds(now);
    if (at - iat > idle || at - ats > max || iat > at + 60) return null;
    const sessionId = typeof payload.sid === "string" ? payload.sid : undefined;
    return {
      adminId: sub,
      sessionVersion: sv,
      authTime: ats,
      issuedAt: iat,
      remember,
      ...(sessionId && { sessionId }),
    };
  } catch {
    return null;
  }
}

/** Whether a valid session is old enough to re-sign, resetting its idle clock. */
export const refreshDue = (claims: AdminClaims, now: Date | number = Date.now()) =>
  seconds(now) - claims.issuedAt >= REFRESH_AFTER_SECONDS;

export async function signPending(
  { adminId, sessionVersion, stage, remember = false }: PendingClaims,
  now: Date | number = Date.now(),
) {
  return new SignJWT({ typ: "admin-pending", sv: sessionVersion, stage, ...(remember && { rem: true }) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(adminId)
    .setAudience(AUDIENCE)
    .setIssuedAt(seconds(now))
    .setExpirationTime(seconds(now) + ADMIN_PENDING_MINUTES * 60)
    .sign(key());
}

/** The claims of a valid pending token; null for anything else (a session token too). */
export async function verifyPending(
  token: string | undefined,
  now: Date | number = Date.now(),
): Promise<PendingClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), {
      algorithms: ["HS256"],
      audience: AUDIENCE,
      currentDate: new Date(now),
    });
    const { sub, sv, stage } = payload;
    if (payload.typ !== "admin-pending" || !sub || typeof sv !== "number" || (stage !== "code" && stage !== "enrol"))
      return null;
    return { adminId: sub, sessionVersion: sv, stage, remember: payload.rem === true };
  } catch {
    return null;
  }
}

/**
 * The session cookie: unreadable by scripts, HTTPS-only in production and sent only to this host
 * (no Domain). SameSite lax, not strict: strict drops it whenever the console is opened from
 * another site (a link in an email or chat, or Vercel's sign-in in front of a preview host), so
 * staff looked signed out. Lax still keeps it off every request another site sends but a plain
 * link, and the proxy refuses any change whose Origin isn't the console. It lives as long as the
 * longest session (30 days when remembered); the token inside decides when it really ends.
 */
export function adminCookie(token: string, remember = false) {
  return {
    name: ADMIN_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: remember ? ADMIN_REMEMBER_DAYS * 86_400 : ADMIN_MAX_HOURS * 3600,
  };
}
export const clearedAdminCookie = { ...adminCookie(""), maxAge: 0 };

export function pendingCookie(token: string) {
  return { ...adminCookie(token), name: ADMIN_PENDING_COOKIE, maxAge: ADMIN_PENDING_MINUTES * 60 };
}
export const clearedPendingCookie = { ...pendingCookie(""), maxAge: 0 };
