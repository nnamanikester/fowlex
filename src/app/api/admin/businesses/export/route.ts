import { adminAction } from "@/lib/admin/audit";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { businessesCsv, DIRECTORY_ORDER, DIRECTORY_SORTS, directoryFilters } from "@/lib/admin/businesses";
import { sortAsk } from "@/lib/paging";

/**
 * Every business that matches the list's search, view and filters, in its order, as CSV: the
 * console's Export, all of them, not the page shown. Staff's export is kept in the admin audit log
 * (businesses.read, export) with what it was asked for and how many rows it held.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("businesses.read");
  const params = new URL(request.url).searchParams;
  const asked = { ...directoryFilters(params), ...sortAsk(params, DIRECTORY_SORTS, DIRECTORY_ORDER) };
  const { csv, rows } = await businessesCsv(asked);
  await adminAction({ action: "businesses.read", kind: "export", after: { list: "businesses", ...asked, rows } }, async () => rows);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="fowlex-businesses.csv"',
      "Cache-Control": "no-store",
    },
  });
});
