import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { choicesFor } from "@/lib/offline/choices";

/** What forms choose from, for the farm in view: kept on the phone so a flow can pick with no signal. */
export const GET = apiRoute(async () => {
  const actor = await requireSession();
  return NextResponse.json(await choicesFor(actor));
});
