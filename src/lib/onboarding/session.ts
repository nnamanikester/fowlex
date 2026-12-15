import "server-only";

import { cookies } from "next/headers";

import { signupAccount } from "./signup";
import { HttpError } from "@/lib/auth/guard";
import { getSessionUser } from "@/lib/auth/current-user";
import { SIGNUP_COOKIE, verifySignup } from "@/lib/auth/jwt";
import { AccountModel } from "@/models/account";

/** The account signing up, from the sign-up cookie; a 401 when there's none (or it ended). */
export async function requireSignup() {
  const account = await signupAccount(await verifySignup((await cookies()).get(SIGNUP_COOKIE)?.value));
  if (!account) throw new HttpError(401, "signup_expired", "Sign in to carry on where you stopped.");
  return account;
}

/**
 * Whose email is being confirmed: the account signing up, or whoever is signed in (they chose
 * "Do this later" and are confirming it now). A 401 for anyone else.
 */
export async function confirmingAccount() {
  const signingUp = await signupAccount(await verifySignup((await cookies()).get(SIGNUP_COOKIE)?.value));
  if (signingUp) return signingUp;
  const user = await getSessionUser();
  const account = user && (await AccountModel.findById(user.accountId));
  if (!account) throw new HttpError(401, "unauthenticated", "Sign in first.");
  return account;
}

/** Where a request came from, kept with the terms someone agreed to. */
export function requestOrigin(request: Request) {
  return {
    origin: new URL(request.url).origin,
    ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "",
    userAgent: request.headers.get("user-agent") ?? "",
  };
}
