import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { setOwnPin } from "@/lib/wallets/own-withdrawal";

/** Sets the staff member's withdrawal PIN: `{ pin, password, code }`. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("treasury.withdraw");
  const body = await bodyOf(request);
  return NextResponse.json(await setOwnPin(body));
});
