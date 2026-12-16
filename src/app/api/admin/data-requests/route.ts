import { NextResponse } from "next/server";

import { adminRoute, requireAdmin, requireAdminPermission } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { deletionForBusiness, exportForBusiness, listDataRequests } from "@/lib/admin/data-requests";
import { HttpError } from "@/lib/auth/guard";

/** Every request about a business's data, newest first (data.export or data.delete). */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "data.export") && !canAdmin(admin.role, "data.delete"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  return NextResponse.json({ requests: await listDataRequests() });
});

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "business";

/**
 * A business's request, handled and recorded: `{ kind: "export", businessId, requestedBy, note? }`
 * answers with the file to send them (data.export); `{ kind: "deletion", businessId, requestedBy,
 * reason, confirmName }` schedules its deletion as any is, 30 days on (data.delete).
 */
export const POST = adminRoute(async (request: Request) => {
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const businessId = typeof body.businessId === "string" ? body.businessId : "";
  if (body.kind === "export") {
    await requireAdminPermission("data.export");
    const out = await exportForBusiness(businessId, body);
    const day = out.file.exportedAt.slice(0, 10);
    return new Response(JSON.stringify(out.file, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="fowlex-${slug(out.name)}-${day}.json"`,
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
