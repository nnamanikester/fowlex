import { adminAction } from "@/lib/admin/audit";
import { DIRECTORY_CSV, directoryFilters, directoryReader } from "@/lib/admin/businesses";
import { DIRECTORY_SORTABLE } from "@/lib/admin/directory-sorts";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { csvDownload } from "@/lib/csv-stream";
import { sortAsk } from "@/lib/paging";

/**
 * Every business that matches the list's search, view and filters, in its order, as CSV: the
 * console's Export, all of them, not the page shown, streamed a batch at a time. Staff's export is
 * kept in the admin audit log (businesses.read, export) with what it asked for.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("businesses.read");
  const params = new URL(request.url).searchParams;
  const filters = directoryFilters(params);
  const order = sortAsk(params, DIRECTORY_SORTABLE);
  const read = await directoryReader({ ...filters, order });
  await adminAction(
    { action: "businesses.read", kind: "export", after: { list: "businesses", ...filters, ...order } },
    async () => null,
  );
  return csvDownload({ filename: "fowlex-businesses", ...DIRECTORY_CSV, read });
});
