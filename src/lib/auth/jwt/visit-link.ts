import { jwtVerify, SignJWT } from "jose";

import { key } from "./key";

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
