import { AuditTable } from "./audit-table";
import type { CurrentUser } from "@/lib/auth/current-user";
import { loadAudit } from "@/lib/page-data";

/** Who changed what, newest first (a part, 17.10). */
export async function AuditPart({ user }: { user: CurrentUser }) {
  return <AuditTable rows={await loadAudit(user)} />;
}
