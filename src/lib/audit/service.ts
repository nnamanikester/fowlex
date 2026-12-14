import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { hrefOf } from "@/lib/activity/resources";
import { connectDb } from "@/lib/db";
import { AuditLogModel } from "@/models/audit-log";

/** The latest changes on the farm and to the whole business's records, newest first, for the audit page. */
export async function listAudit(actor: CurrentUser, limit = 1000) {
  await connectDb();
  const rows = await AuditLogModel.find({ businessId: actor.businessId, farmId: { $in: [actor.farmId, null] } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return rows.map((r) => ({
    id: String(r._id),
    at: r.createdAt.toISOString(),
    actorName: r.actorName ?? "System",
    action: r.action as "create" | "update" | "delete" | "restore" | "event",
    event: r.event ?? null,
    origin: r.origin ?? null,
    model: r.model,
    label: r.label ?? "",
    // Where the record is, or its list once deleted.
    href:
      r.action === "event"
        ? null
        : hrefOf(r.model, { docId: String(r.docId), refs: (r.refs ?? {}) as Record<string, string>, action: r.action }),
    changes: (r.changes ?? []).map((c) => ({ field: c.field, before: c.before ?? null, after: c.after ?? null })),
  }));
}

export type AuditRow = Awaited<ReturnType<typeof listAudit>>[number];
