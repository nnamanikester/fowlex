import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { signSignup, signupCookie } from "@/lib/auth/jwt";
import { requestOrigin, requireSignup } from "@/lib/onboarding/session";
import { saveSignup, signUp, signupView } from "@/lib/onboarding/signup";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";

/**
 * Signing up. POST `{ name, phone, email, password, terms, plan?, interval? }` makes the account
 * (and emails the code), and sets the sign-up cookie: from then on the screens save their answers
 * with PATCH and read where they are with GET.
 */
export const POST = apiRoute(async (request: Request) => {
  await limit(RULES.signupIp, ipOf(request));
  const body = await bodyOf(request);
  const account = await signUp(body, requestOrigin(request));
  const response = NextResponse.json(await signupView(account._id), { status: 201 });
  response.cookies.set(
    signupCookie(await signSignup({ accountId: String(account._id), sessionVersion: account.sessionVersion })),
  );
  return response;
});

export const GET = apiRoute(async () => {
  const account = await requireSignup();
  return NextResponse.json(await signupView(account._id));
});

/** Saves the answers a screen gave, and the screen they're on: `{ businessName?, keeps?, farms?, plan?, interval?, step? }`. */
export const PATCH = apiRoute(async (request: Request) => {
  const account = await requireSignup();
  return NextResponse.json(await saveSignup(String(account._id), await bodyOf(request)));
});
