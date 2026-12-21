import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type AdminUser, currentAdmin, requestOrigin } from "./context";
import type { AdminEvent } from "./labels";
import { type AdminAction, canAdmin } from "./permissions";
import { currentOp } from "@/lib/audit/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { AdminAuditModel } from "@/models/admin-audit";

/** What a risky change needs said about it, at least. */
export const REASON_MIN = 10;

/**
 * Changes that can't be taken back lightly: money out (refunds, wallet corrections, Fowlex's own
 * withdrawal, reviewing or freezing businesses' withdrawals), a business switched off or its data
 * deleted, and a plan's price. Each refuses to run without a reason of at least REASON_MIN
 * characters. `action:kind` names one kind of an action (a plan's price, not its name).
 */
export const RISKY = [
  "refund.issue",
  "data.delete",
  "wallet.correct",
  "wallet.fund",
  "business.suspend",
  "treasury.withdraw",
  "withdrawal.review",
  "withdrawals.freeze",
  "plans.edit:price",
  // Someone's way of signing in taken away (a lost phone): staff's own, or a business person's.
  "staff.manage:reset_authenticator",
  "staff.manage:reset_password",
  "support.reply:reset_two_step",
] as const;

export const isRisky = (action: string, kind?: string | null) =>
  (RISKY as readonly string[]).includes(action) ||
  (!!kind && (RISKY as readonly string[]).includes(`${action}:${kind}`));

export type Target = { businessId?: unknown; type?: string | null; id?: unknown };

const plain = (value: unknown): unknown => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
const targetOf = (target: Target = {}) => ({
  businessId: target.businessId == null ? null : new Types.ObjectId(String(target.businessId)),
  type: target.type ?? null,
  id: target.id == null ? null : String(target.id),
});

/**
 * Does one change from the console and logs it, together: `fn` makes the change with the
 * transaction's `session`, and the audit row (who, what, which business and record, before and
 * after, the reason, where from) is written in the same transaction. A change that fails leaves
 * no row; a row can't be written without its change.
 *
 * Refused before anything runs: nobody signed in (401), a role the table doesn't allow (403), or a
 * risky change without a reason (400, on the `reason` field). `after` may be worked out from what
 * `fn` returns.
 */
export async function adminAction<T>(
  {
    action,
    kind = null,
    target,
    reason = "",
    before = null,
    after = null,
  }: {
    action: AdminAction;
    kind?: string | null;
    target?: Target;
    reason?: string;
    before?: unknown;
    after?: unknown | ((result: T) => unknown);
  },
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const admin = currentAdmin();
  if (!admin) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (!canAdmin(admin.role, action)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  const why = reason.trim();
  if (isRisky(action, kind) && why.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");

  await connectDb();
  const { ip, userAgent } = requestOrigin();
  return withTransaction(async (session) => {
    const result = await fn(session);
    await AdminAuditModel.create(
      [
        {
          ...who(admin),
          action,
          kind,
          target: targetOf(target),
          before: plain(before),
          after: plain(typeof after === "function" ? (after as (r: T) => unknown)(result) : after),
          reason: why,
          ip,
          userAgent,
          requestId: currentOp(),
          at: new Date(),
        },
      ],
      { session },
    );
    return result;
  });
}

const who = (admin: Pick<AdminUser, "id" | "name" | "email"> | null) => ({
  adminId: admin?.id ?? null,
  adminName: admin?.name ?? "",
  adminEmail: admin?.email ?? "",
});

/**
 * Logs a sign-in, a failed one (with the email typed, even one no staff member has), a lock, a
 * sign-out or an authenticator set up.
 */
export async function logAdminEvent(
  event: AdminEvent,
  admin: { id?: string | null; name?: string; email: string },
  { kind = null }: { kind?: string | null } = {},
) {
  await connectDb();
  const { ip, userAgent } = requestOrigin();
  await AdminAuditModel.create({
    adminId: admin.id ?? null,
    adminName: admin.name ?? "",
    adminEmail: admin.email.trim().toLowerCase().slice(0, 200),
    action: event,
    kind,
    ip,
    userAgent,
    requestId: currentOp(),
    at: new Date(),
  });
}
