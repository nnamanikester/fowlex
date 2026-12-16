import { NextResponse } from "next/server";

import { apiRoute, HttpError } from "@/lib/auth/guard";
import { startSession } from "@/lib/auth/memberships";
import { changeEmail, confirmByCode, confirmByLink, sendConfirmation } from "@/lib/onboarding/email";
import { confirmingAccount, requireSignup } from "@/lib/onboarding/session";
import { emailFree, makeBusiness } from "@/lib/onboarding/signup";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";

/**
 * Sign-up's other steps, by name:
 *
 * - `email` `{ email }`: is it free to sign up with (the email screen asks before moving on);
 * - `code`: send the confirmation email again; `confirm` `{ code }`: confirm with its code;
 *   `change-email` `{ email }`: a typo fixed, and a code sent there. These three also work for
 *   someone signed in who chose to confirm later;
 * - `link` `{ token }`: confirm with the email's button, from the page it opens;
 * - `business`: make the business on the plan chosen, and sign in to it.
 */
export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ action: string }> }) => {
  const { action } = await params;
  const body = await bodyOf(request);
  const origin = new URL(request.url).origin;
  const ip = ipOf(request);
  switch (action) {
    case "email":
      await limit(RULES.emailCheckIp, ip);
      return NextResponse.json(await emailFree(body.email));
    case "code":
      await limit(RULES.emailCodeIp, ip);
      return NextResponse.json(await sendConfirmation(await confirmingAccount(), origin));
    case "confirm": {
      await limit(RULES.emailConfirmIp, ip);
      const accountId = String((await confirmingAccount())._id);
      await limit(RULES.emailConfirmAccount, accountId);
      return NextResponse.json(await confirmByCode(accountId, body.code));
    }
    case "link": {
      await limit(RULES.emailConfirmIp, ip);
      // The email's button, pressed on the page it opens (a link scanner opening it confirms nothing).
      const accountId = await confirmByLink(body.token);
      if (!accountId)
        throw new HttpError(
          400,
          "invalid_link",
          "That link has been used or has run out. Send a new code from Fowlex.",
        );
      return NextResponse.json({ confirmed: true });
    }
    case "change-email":
      await limit(RULES.emailCodeIp, ip);
      return NextResponse.json(await changeEmail(String((await confirmingAccount())._id), body.email, origin));
    case "business": {
      const signingUp = await requireSignup();
      const { member, account } = await makeBusiness(String(signingUp._id));
      return startSession(NextResponse.json({ home: "/setup" }, { status: 201 }), member, account);
    }
  }
  throw new HttpError(404, "not_found", "Not found.");
});
