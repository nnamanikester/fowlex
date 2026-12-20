import { NextResponse } from "next/server";

import { apiRoute, HttpError } from "@/lib/auth/guard";
import { reauthenticate, requireSelf } from "@/lib/auth/self";
import { hasTwoStep, makeBackupCodes } from "@/lib/auth/two-step";
import { bodyOf } from "@/lib/request-body";

/** Ten new backup codes (their password again); the old ones stop working. Shown this once. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  await reauthenticate(request, user, (await bodyOf(request)).password);
  if (!(await hasTwoStep(user.accountId)))
    throw new HttpError(409, "two_step_off", "Set up a passkey or an authenticator app first.");
  return NextResponse.json(
    { backupCodes: await makeBackupCodes(user.accountId) },
    { headers: { "Cache-Control": "no-store" } },
  );
});
