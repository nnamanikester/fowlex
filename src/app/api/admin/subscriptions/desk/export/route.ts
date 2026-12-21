import { adminAction } from "@/lib/admin/audit";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { DESK_ORDER, DESK_SORTS, deskFilters, subscriptionsCsv } from "@/lib/billing/desk";
import { sortAsk } from "@/lib/paging";

/**
 * Every subscription that matches the desk's view and filters, in its order, as CSV: the console's
 * Export, all of them, not the page shown. Staff's export is kept in the admin audit log (their
 * read permission, export) with what it was asked for and how many rows it held.
 */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  const action = canAdmin(admin.role, "payments.read") ? "payments.read" : "subscription.change";
  if (!canAdmin(admin.role, action)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  const params = new URL(request.url).searchParams;
  const asked = { ...deskFilters(params), ...sortAsk(params, DESK_SORTS, DESK_ORDER) };
  const { csv, rows } = await subscriptionsCsv(asked);
  await adminAction({ action, kind: "export", after: { list: "subscriptions", ...asked, rows } }, async () => rows);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="fowlex-subscriptions.csv"',
      "Cache-Control": "no-store",
    },
  });
});
