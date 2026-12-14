import "server-only";

import type { ClientSession } from "mongoose";

import { adminAction } from "./audit";
import { currentAdmin } from "./context";
import { ADMIN_ROLES, type AdminRole } from "./permissions";
import { normaliseEmail, oneTimePassword } from "./service";
import { hashPassword } from "@/lib/auth/hash";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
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

export async function listStaff(): Promise<StaffMember[]> {
  await connectDb();
  const me = currentAdmin();
  const staff = await PlatformUserModel.find({}).sort({ status: 1, name: 1 }).lean();
  return staff.map((s) => ({
    id: String(s._id),
    name: s.name,
    email: s.email,
    role: s.role as AdminRole,
    status: s.status as StaffMember["status"],
    enrolled: !!s.totpEnabledAt,
    invited: s.mustChangePassword,
    lastLoginAt: s.lastLoginAt ? s.lastLoginAt.toISOString() : null,
    isYou: String(s._id) === me?.id,
  }));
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
 * For a lost phone: takes their authenticator and recovery codes away and ends their sessions. At
 * their next sign-in (with their password) they set up a new one.
 */
export async function resetAuthenticator(id: string) {
  const member = await staffMember(id);
  await adminAction(
    {
      action: "staff.manage",
      kind: "reset_authenticator",
      target: { type: "staff", id: member._id },
      before: { enrolled: !!member.totpEnabledAt },
      after: { enrolled: false },
    },
    async (session) => {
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
