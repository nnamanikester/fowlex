import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { searchLedger } from "@/lib/wallets/explorer";

/**
 * Every wallet's lines (payments.read), newest first, a page at a time: `?q=` finds a reference,
 * purpose, counterparty or business; `?owner=platform|business`, `?category=`, `?status=` narrow
 * it; `?before=` is the last page's `next`.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("payments.read");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(
    await searchLedger({
      q: p.get("q") ?? "",
      owner: p.get("owner") ?? "",
      category: p.get("category") ?? "",
      status: p.get("status") ?? "",
      before: p.get("before") ?? "",
    }),
  );
});
