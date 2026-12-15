import { NextResponse } from "next/server";

import { apiRoute, requireRole } from "@/lib/auth/guard";
import { saveSetup } from "@/lib/onboarding/setup";
import { bodyOf } from "@/lib/request-body";
import { deviceOf } from "@/lib/wallets/security";

/**
 * Setting the business up after sign-up (owners): one screen's answer by its name (`farm`,
 * `houses`, `stock`, `categories`, `prices`, `payments`, `bank`, `pin`, `farm-bank`), `skip` an
 * optional screen, `step` to save where they are, or `finish`. `next` in the body is the screen
 * they go on to. Answers `{ saved, view }`.
 */
export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ step: string }> }) => {
  const owner = await requireRole("owner");
  const { step } = await params;
  return NextResponse.json(
    await saveSetup(owner, step, await bodyOf(request), {
      device: deviceOf(request),
      origin: new URL(request.url).origin,
    }),
  );
});
