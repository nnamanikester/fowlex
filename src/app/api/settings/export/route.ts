import { after, NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requestExport } from "@/lib/exports/service";

/**
 * Export everything (owners): the .zip at once, or for a big business `202 { queued, email }`,
 * built after answering and emailed as a link. A read (GET), so a read-only business can too.
 */
export const GET = apiRoute(async () => {
  const user = await requirePermission("settings.manage");
  const answer = await requestExport(user);
  if (answer.kind === "file")
    return new Response(Buffer.from(answer.bytes), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${answer.filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  // Built once this answer is sent (the daily pass catches one that stops).
  if (answer.build) {
    const build = answer.build;
    try {
      after(build);
    } catch {
      void build().catch((error) => console.error("[export] background build", error));
    }
  }
  return NextResponse.json({ queued: true, id: answer.id, email: answer.email }, { status: 202 });
});
