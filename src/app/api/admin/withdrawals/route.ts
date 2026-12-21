import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { pageAsk } from "@/lib/paging";
import { withdrawalQueue } from "@/lib/wallets/withdrawals";

/** One list's page and size, from its own `<list>Page` and `<list>Size`. */
const pageOf = (params: URLSearchParams, list: string) =>
  pageAsk(new URLSearchParams({ page: params.get(`${list}Page`) ?? "", size: params.get(`${list}Size`) ?? "" }));

/**
 * The Withdrawals page: a page each of what waits for review (`reviewPage`, `reviewSize`), the
 * latest (`recentPage`, `recentSize`) and the frozen businesses (`frozenPage`, `frozenSize`), each
 * with its total; whether every business is frozen; and the rules.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("payments.read");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(
    await withdrawalQueue({ review: pageOf(p, "review"), recent: pageOf(p, "recent"), frozen: pageOf(p, "frozen") }),
  );
});
