import { NextResponse } from "next/server";

import { choosingAccount, membershipFor, startSession } from "@/lib/auth/memberships";
import { homeFor, type Role } from "@/lib/auth/permissions";

/**
 * Opens one of the person's businesses: after signing in (the account cookie a password just
 * earned), or from the business switcher (their session). The membership must be their own
 * account's and active; anyone else's is "not found". A new session is made for it, so nobody
 * signs in again.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { membershipId?: unknown };
  const choosing = await choosingAccount();
  const accountId = choosing?.accountId;
  if (!accountId)
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Sign in again to choose a business." } },
      { status: 401 },
    );
  const found = await membershipFor(accountId, body.membershipId);
  if (!found)
    return NextResponse.json(
      { error: { code: "not_found", message: "That business isn't one of yours any more." } },
      { status: 404 },
    );
  return startSession(NextResponse.json({ home: homeFor(found.member.role as Role) }), found.member, found.account, {
    method: choosing!.method,
  });
}
