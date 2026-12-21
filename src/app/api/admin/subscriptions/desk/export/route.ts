import { adminAction } from "@/lib/admin/audit";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { DESK_CSV, deskFilters, deskReader } from "@/lib/billing/desk";
import { DESK_SORTABLE } from "@/lib/billing/desk-sorts";
import { csvDownload } from "@/lib/csv-stream";
import { sortAsk } from "@/lib/paging";

/**
 * Every subscription that matches the desk's view and filters, in its order, as CSV: the console's
 * Export, all of them, not the page shown, streamed a batch at a time. Staff's export is kept in
 * the admin audit log (their read permission, export) with what it asked for.
 */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  const action = canAdmin(admin.role, "payments.read") ? "payments.read" : "subscription.change";
  if (!canAdmin(admin.role, action)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  const params = new URL(request.url).searchParams;
  const filters = deskFilters(params);
  const order = sortAsk(params, DESK_SORTABLE);
  const read = await deskReader({ ...filters, order });
  await adminAction(
    { action, kind: "export", after: { list: "subscriptions", ...filters, ...order } },
    async () => null,
  );
  return csvDownload({ filename: "fowlex-subscriptions", ...DESK_CSV, read });
});
