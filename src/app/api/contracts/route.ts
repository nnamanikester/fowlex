import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import type { ContractStatus } from "@/lib/contracts/rules";
import { createContract, pageContracts } from "@/lib/contracts/service";
import { CONTRACT_SORTS } from "@/lib/contracts/sorts";
import { pageAsk, sortAsk } from "@/lib/paging";

const STATUSES: ContractStatus[] = ["active", "draft", "expired", "terminated"];

/**
 * A page of contracts, newest start first (`?page=`, `?size=`): one customer's (`customerId`),
 * those standing at `status` today, matching `q` (number or customer); `sort=&dir=` orders the
 * whole list by status, price, minimum or when it runs to.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("contract.read");
  await requireFeature("contracts");
  const p = new URL(request.url).searchParams;
  const ask = pageAsk(p);
  const status = p.get("status") || undefined;
  if (status && !STATUSES.includes(status as ContractStatus))
    throw new HttpError(400, "invalid", "Choose active, draft, expired or terminated.", "status");
  return NextResponse.json(
    await pageContracts(
      actor.businessId,
      {
        customerId: p.get("customerId") ?? undefined,
        status: status as ContractStatus | undefined,
        q: p.get("q") ?? "",
      },
      ask,
      { sort: sortAsk(p, CONTRACT_SORTS) },
    ),
  );
});

/** Writes a contract: a draft, or active at once (`activate: true`). */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("contract.write");
  await requireFeature("contracts");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createContract(actor, body), { status: 201 });
});
