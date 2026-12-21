import "server-only";

import type { ClientSession } from "mongoose";

import { adminAction } from "./audit";
import { currentAdmin } from "./context";
import { actionLabel } from "./labels";
import { ADMIN_ROLES, type AdminAction, adminActionsOf, type AdminRole, PERMISSION_LABELS } from "./permissions";
import { normaliseEmail, oneTimePassword, resetPlatformPassword } from "./service";
import { hashPassword } from "@/lib/auth/hash";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { PasskeyModel } from "@/models/passkey";
import { PlatformUserModel } from "@/models/platform-user";

/** One member of Fowlex's staff, as the Staff page lists them. */
export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: "active" | "disabled";
  /** Has an authenticator in use (else they set one up at their next sign-in). */
  enrolled: boolean;
  /** Still to sign in for the first time with their one-time password. */
  invited: boolean;
  lastLoginAt: string | null;
  isYou: boolean;
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A page of the staff (active first, then by name), matching `q` (name or email), with the total. */
export async function listStaff({ q = "", ...ask }: Partial<PageAsk> & { q?: string } = {}): Promise<
  Paged<StaffMember>
> {
  await connectDb();
  const me = currentAdmin();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  const words = q.trim();
  const filter = words
    ? { $or: [{ name: new RegExp(escape(words), "i") }, { email: new RegExp(escape(words), "i") }] }
    : {};
  const [staff, total] = await Promise.all([
    PlatformUserModel.find(filter).sort({ status: 1, name: 1, _id: 1 }).skip(skipOf(want)).limit(want.size).lean(),
    PlatformUserModel.countDocuments(filter),
  ]);
  const withPasskeys = await PasskeyModel.distinct("ownerId", {
    ownerType: "platform",
    ownerId: { $in: staff.map((s) => s._id) },
  });
  const passkeyOwners = new Set(withPasskeys.map(String));
  const rows = staff.map((s) => ({
    id: String(s._id),
    name: s.name,
    email: s.email,
    role: s.role as AdminRole,
    status: s.status as StaffMember["status"],
    // A second step in use: an authenticator, or a passkey.
    enrolled: !!s.totpEnabledAt || passkeyOwners.has(String(s._id)),
    invited: s.mustChangePassword,
    lastLoginAt: s.lastLoginAt ? s.lastLoginAt.toISOString() : null,
    isYou: String(s._id) === me?.id,
  }));
  return pagedOf(rows, total, want);
}

const snapshot = (s: { name: string; email: string; role: string; status: string }) => ({
  name: s.name,
  email: s.email,
  role: s.role,
  status: s.status,
});

/**
 * Adds someone to Fowlex's staff with a one-time password, shown once to whoever added them. They
 * choose their own password and set up their authenticator at their first sign-in.
 */
export async function inviteStaff(input: { name?: unknown; email?: unknown; role?: unknown }) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? normaliseEmail(input.email) : "";
  const role = input.role as AdminRole;
  if (!name) throw new HttpError(400, "invalid", "Enter their name.", "name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "invalid", "Enter a valid email.", "email");
  if (!ADMIN_ROLES.includes(role)) throw new HttpError(400, "invalid", "Choose a role.", "role");
  await connectDb();
  if (await PlatformUserModel.exists({ email }))
    throw new HttpError(409, "taken", "Someone on the staff already has that email.", "email");

  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);
  const user = await adminAction(
    {
      action: "staff.manage",
      kind: "invite",
      target: { type: "staff" },
      after: (u: { id: string }) => ({ id: u.id, name, email, role }),
    },
    async (session) => {
      const [made] = await PlatformUserModel.create([{ name, email, role, passwordHash, mustChangePassword: true }], {
        session,
      });
      return { id: String(made._id) };
    },
  );
  return { id: user.id, password };
}

/**
 * The last active super admin stays one: nobody (themselves included) can turn them off or give
 * them another role, so there's always someone who can manage the staff. Checked inside the
 * change's transaction, after it, so two changes at once can't both pass.
 */
async function keepASuperAdmin(session: ClientSession) {
  // Every active super admin is written to, so two such changes at once conflict, and the second
  // runs again after the first has committed (and sees it).
  const touched = await PlatformUserModel.updateMany(
    { role: "super_admin", status: "active" },
    { $set: { updatedAt: new Date() } },
    { session, timestamps: false },
  );
  if (touched.matchedCount === 0)
    throw new HttpError(
      409,
      "last_super_admin",
      "Fowlex needs at least one active super admin. Make someone else one first.",
    );
}

async function staffMember(id: string) {
  await connectDb();
  const member = /^[a-f\d]{24}$/i.test(id) ? await PlatformUserModel.findById(id) : null;
  if (!member) throw new HttpError(404, "not_found", "That person isn't on the staff.");
  return member;
}

/** Gives someone another role. Takes effect on their next request. */
export async function changeRole(id: string, role: unknown) {
  if (!ADMIN_ROLES.includes(role as AdminRole)) throw new HttpError(400, "invalid", "Choose a role.", "role");
  const member = await staffMember(id);
  if (member.role === role) return;
  await adminAction(
    {
      action: "staff.manage",
      kind: "role",
      target: { type: "staff", id: member._id },
      before: { role: member.role },
      after: { role },
    },
    async (session) => {
      await PlatformUserModel.updateOne({ _id: member._id }, { role }, { session });
      await keepASuperAdmin(session);
    },
  );
}

/** Turns someone off (their sessions end at once) or back on. */
export async function setStatus(id: string, status: unknown) {
  if (status !== "active" && status !== "disabled") throw new HttpError(400, "invalid", "Choose on or off.", "status");
  const member = await staffMember(id);
  if (member.status === status) return;
  await adminAction(
    {
      action: "staff.manage",
      kind: status === "disabled" ? "turn_off" : "turn_on",
      target: { type: "staff", id: member._id },
      before: snapshot(member),
      after: { ...snapshot(member), status },
    },
    async (session) => {
      await PlatformUserModel.updateOne(
        { _id: member._id },
        { status, ...(status === "disabled" && { $inc: { sessionVersion: 1 } }) },
        { session },
      );
      await keepASuperAdmin(session);
    },
  );
}

/**
 * For a lost phone: takes their authenticator, passkeys and recovery codes away and ends their
 * sessions, with a reason. At their next sign-in (with their password) they set up a new one.
 */
export async function resetAuthenticator(id: string, reason = "") {
  const member = await staffMember(id);
  const passkeys = await PasskeyModel.countDocuments({ ownerType: "platform", ownerId: member._id });
  await adminAction(
    {
      action: "staff.manage",
      kind: "reset_authenticator",
      target: { type: "staff", id: member._id },
      reason,
      before: { enrolled: !!member.totpEnabledAt, passkeys },
      after: { enrolled: false, passkeys: 0 },
    },
    async (session) => {
      await PasskeyModel.deleteMany({ ownerType: "platform", ownerId: member._id }, { session });
      await PlatformUserModel.updateOne(
        { _id: member._id },
        {
          totpSecret: null,
          totpEnabledAt: null,
          totpStartedAt: null,
          totpLastStep: -1,
          recoveryCodeHashes: [],
          $inc: { sessionVersion: 1 },
        },
        { session },
      );
    },
  );
}

/** One member of staff in full: who, what their role lets them do, and what they did lately. */
export type StaffDetail = StaffMember & {
  can: { action: AdminAction; label: string }[];
  recent: {
    at: string;
    action: string;
    label: string;
    kind: string | null;
    businessId: string | null;
    businessName: string | null;
    reason: string;
  }[];
};

/** A member of staff, with what they may do and their latest 50 actions, sign-ins included. */
export async function staffDetail(id: string): Promise<StaffDetail> {
  const member = await staffMember(id);
  const role = member.role as AdminRole;
  const rows = await AdminAuditModel.find({ adminId: member._id }).sort({ at: -1 }).limit(50).lean();
  const ids = [...new Set(rows.flatMap((r) => (r.target?.businessId ? [String(r.target.businessId)] : [])))];
  const names = new Map(
    (
      await BusinessModel.find({ _id: { $in: ids } }, { name: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean()
    ).map((b) => [String(b._id), b.name]),
  );
  return {
    id: String(member._id),
    name: member.name,
    email: member.email,
    role,
    status: member.status as StaffMember["status"],
    enrolled: !!member.totpEnabledAt || !!(await PasskeyModel.exists({ ownerType: "platform", ownerId: member._id })),
    invited: member.mustChangePassword,
    lastLoginAt: member.lastLoginAt ? member.lastLoginAt.toISOString() : null,
    isYou: String(member._id) === currentAdmin()?.id,
    can: adminActionsOf(role).map((action) => ({ action, label: PERMISSION_LABELS[action] })),
    recent: rows.map((r) => {
      const businessId = r.target?.businessId ? String(r.target.businessId) : null;
      return {
        at: r.at.toISOString(),
        action: r.action,
        label: actionLabel(r.action),
        kind: r.kind ?? null,
        businessId,
        businessName: businessId ? (names.get(businessId) ?? null) : null,
        reason: r.reason,
      };
    }),
  };
}

/**
 * A colleague forgot their console password (never reset by email): a new one-time password, shown
 * once to whoever gave it, with a reason in the audit log. Their old password stops working at
 * once, every session ends, and their authenticator, passkeys and recovery codes go too, so their
 * next sign-in is a first one. Not your own: ask another super admin (or `yarn admin:reset-password`).
 */
export async function resetStaffPassword(id: string, reason = "") {
  const member = await staffMember(id);
  if (String(member._id) === currentAdmin()?.id)
    throw new HttpError(409, "not_yourself", "Change your own password from My account.");
  const result = await adminAction(
    {
      action: "staff.manage",
      kind: "reset_password",
      target: { type: "staff", id: member._id },
      reason,
      before: { enrolled: !!member.totpEnabledAt },
      after: { oneTimePassword: true, enrolled: false },
    },
    async () => resetPlatformPassword(member.email),
  );
  if (!result.ok) throw new HttpError(404, "not_found", "That person isn't on the staff.");
  return { password: result.password };
}
