import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { chicksOptions } from "@/lib/batches/chicks-options";

/** What adding a batch starts from (the houses, hatcheries and last batch), for the flow host. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("batch.write");
  return NextResponse.json(await chicksOptions(actor));
});
