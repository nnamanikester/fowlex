import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { saveCompanyBank } from "@/lib/wallets/own-withdrawal";

/** Sets Fowlex's company bank account: `{ bankCode, accountNumber, code, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("treasury.withdraw");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const bank = await saveCompanyBank(body);
  return NextResponse.json({ accountName: bank.accountName, bankName: bank.bankName });
});
