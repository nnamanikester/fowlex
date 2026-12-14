import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { refused } from "../respond";
import { adminRoute } from "@/lib/admin/guard";
import { makeQr, qrPath } from "@/lib/admin/qr";
import { startEnrolment } from "@/lib/admin/service";
import { ADMIN_PENDING_COOKIE, verifyPending } from "@/lib/admin/session";

/**
 * Starts setting up an authenticator, after the password, for someone with none: a new secret, as
 * a QR code to scan and as text to type. Asked again within ten minutes (a reload, a second
 * tab), it's the same secret.
 */
export const POST = adminRoute(async () => {
  const pending = await verifyPending((await cookies()).get(ADMIN_PENDING_COOKIE)?.value);
  if (!pending) return refused({ ok: false, reason: "start-again" }, "");
  const result = await startEnrolment(pending);
  if ("ok" in result) return refused(result, "");
  const qr = makeQr(result.uri);
  return NextResponse.json(
    { ...result, qr: { size: qr.size, path: qrPath(qr) } },
    // The secret is in this answer: never kept by a cache.
    { headers: { "Cache-Control": "no-store" } },
  );
});
