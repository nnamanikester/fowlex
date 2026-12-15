import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { feeSchedules, saveFeeSchedule } from "@/lib/money/schedule";
import { listPlans } from "@/lib/plans/service";

/** What's charged on money, per country: Paystack's fees, and Fowlex's own charge per plan. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("plans.edit");
  const plans = (await listPlans()).map((p) => ({ key: p.key, name: p.name }));
  return NextResponse.json({ schedules: await feeSchedules(), plans });
});

/** Saves one country's schedule: `{ schedule, reason }`. */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ schedule: await saveFeeSchedule(body) });
});
