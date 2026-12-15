import { NextResponse } from "next/server";

import { apiRoute, requireRole } from "@/lib/auth/guard";
import { checklistFor, dismissChecklist } from "@/lib/onboarding/checklist";

/** The getting-started checklist for the Overview (owners): its items, or null when there's none to show. */
export const GET = apiRoute(async () => {
  const owner = await requireRole("owner");
  return NextResponse.json(await checklistFor(owner));
});

/** Closes the getting-started card for good. */
export const DELETE = apiRoute(async () => {
  const owner = await requireRole("owner");
  await dismissChecklist(owner);
  return new NextResponse(null, { status: 204 });
});
