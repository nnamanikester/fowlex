import { NextResponse } from "next/server";

import { adminRoute, requireAdmin, requireAdminPermission } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { exportZip } from "@/lib/admin/data-export";
import { deletionForBusiness, exportForBusiness, listDataRequests } from "@/lib/admin/data-requests";
import { HttpError } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";

/**
 * A page of the requests about a business's data, newest first (`?kind=` export or deletion), with
 * the total and counts by kind (data.export or data.delete).
 */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "data.export") && !canAdmin(admin.role, "data.delete"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(await listDataRequests({ kind: p.get("kind") ?? "", ...pageAsk(p) }));
});

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "business";

/**
 * A business's request, handled and recorded: `{ kind: "export", businessId, requestedBy, note? }`
 * answers with the .zip to send them (a CSV per kind of record, and the full JSON; data.export); `{ kind: "deletion", businessId, requestedBy,
 * reason, confirmName }` schedules its deletion as any is, 30 days on (data.delete).
 */
export const POST = adminRoute(async (request: Request) => {
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const businessId = typeof body.businessId === "string" ? body.businessId : "";
  if (body.kind === "export") {
    await requireAdminPermission("data.export");
    const out = await exportForBusiness(businessId, body);
    const day = out.file.exportedAt.slice(0, 10);
    return new Response(exportZip(out.file, out.name) as BodyInit, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="fowlex-${slug(out.name)}-${day}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  }
  if (body.kind === "deletion") {
    await requireAdminPermission("data.delete");
    return NextResponse.json(await deletionForBusiness(businessId, body), { status: 201 });
  }
  await requireAdmin();
  throw new HttpError(400, "invalid", "Choose an export or a deletion.", "kind");
});
