import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { invoicePdfOf } from "@/lib/billing/invoices";

/** Fowlex's invoice and receipt for one of the business's payments, as a PDF to download. Owners. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/billing/invoices/[id]/pdf">) => {
  const actor = await requirePermission("settings.manage");
  const { bytes, filename } = await invoicePdfOf(actor.businessId, (await context.params).id);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
