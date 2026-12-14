import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

type OldUser = {
  _id: Types.ObjectId;
  businessId?: Types.ObjectId | null;
  farmId?: Types.ObjectId | null;
  accountId?: Types.ObjectId | null;
  email: string;
  name: string;
  role: string;
  status?: string;
  passwordHash?: string | null;
  sessionVersion?: number;
  failedLogins?: number;
  lockedUntil?: Date | null;
  lastLoginAt?: Date | null;
  createdAt?: Date;
};
type OldInvite = { _id: Types.ObjectId; farmId?: Types.ObjectId | null; role: string };

/** Who works on every farm: those who run, keep the books of, or manage the business. */
const EVERY_FARM = ["owner", "finance", "manager"];

/** What moves from a person in one business to their account. */
const SIGN_IN = ["passwordHash", "failedLogins", "lockedUntil", "lastLoginAt"] as const;

/**
 * One login, several businesses. A person used to be one farm's user, with their password; now
 * they have one account (their email, password and sessions) and a membership in each business,
 * with their role and the farms they work on.
 *
 * - Each user gets an account (one per email), with their password, lock and session version, so
 *   nobody is signed out or has to set a new password; the user keeps its id, as the membership.
 * - Their farms: owners, finance and managers every farm; staff and sales the farm they were on;
 *   customers none. `farmId` comes off.
 * - Waiting invites become the business's, with the same farms by role.
 * - Unused reset links are dropped: they named a user, last an hour, and can be asked for again.
 * - Indexes built on the old fields (one user per email, by farm) are dropped; the deploy's index
 *   step builds the new ones next.
 */
export const accountsMigration: Migration = {
  id: "2026-12-19-accounts",
  description: "Give each person one account, and each membership its farms",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const users = db.collection<OldUser>("users");
    const accounts = db.collection("accounts");
    const invites = db.collection<OldInvite>("invites");
    const resets = db.collection("passwordresets");

    const waiting = await users
      .find({ accountId: { $exists: false } })
      .sort({ _id: 1 })
      .toArray();
    const unfarmedUsers = await users.countDocuments({ farmId: { $exists: true } });
    const oldInvites = await invites.find({ farmId: { $exists: true } }).toArray();
    const oldResets = await resets.countDocuments({ accountId: { $exists: false } });
    let accountsMade = 0;

    if (!dryRun) {
      // An index on a field that's going would refuse what comes next, or hold nothing; and one
      // email is no longer one user (a person may be in several businesses).
      for (const [name, going] of [
        ["users", ["farmId", ...SIGN_IN]],
        ["invites", ["farmId"]],
        ["passwordresets", ["userId"]],
      ] as const) {
        const indexes = await db
          .collection(name)
          .indexes()
          .catch(() => []);
        for (const index of indexes) {
          const keys = Object.keys(index.key);
          const emailOnly = name === "users" && keys.length === 1 && keys[0] === "email";
          if (index.name !== "_id_" && (emailOnly || keys.some((k) => (going as readonly string[]).includes(k))))
            await db.collection(name).dropIndex(index.name!);
        }
      }
    }

    for (const user of waiting) {
      const email = user.email.trim().toLowerCase();
      const found = await accounts.findOne({ email }, { projection: { _id: 1 } });
      if (!found) accountsMade++;
      if (dryRun) continue;
      const accountId =
        found?._id ??
        (
          await accounts.insertOne({
            email,
            name: user.name,
            passwordHash: user.passwordHash ?? null,
            status: "active",
            // The same version as the user's, so sessions signed before this go on working.
            sessionVersion: user.sessionVersion ?? 0,
            failedLogins: user.failedLogins ?? 0,
            lockedUntil: user.lockedUntil ?? null,
            lastLoginAt: user.lastLoginAt ?? null,
            createdAt: user.createdAt ?? new Date(),
            updatedAt: new Date(),
          })
        ).insertedId;
      const everyFarm = EVERY_FARM.includes(user.role);
      await users.updateOne(
        { _id: user._id },
        {
          $set: {
            accountId,
            email,
            allFarms: everyFarm,
            farmIds: everyFarm || user.role === "customer" || !user.farmId ? [] : [user.farmId],
          },
          $unset: { farmId: "", passwordHash: "", failedLogins: "", lockedUntil: "", lastLoginAt: "" },
        },
      );
    }

    for (const invite of oldInvites) {
      if (dryRun) continue;
      const everyFarm = EVERY_FARM.includes(invite.role);
      await invites.updateOne(
        { _id: invite._id },
        {
          $set: {
            allFarms: everyFarm,
            farmIds: everyFarm || invite.role === "customer" || !invite.farmId ? [] : [invite.farmId],
          },
          $unset: { farmId: "" },
        },
      );
    }

    // Anything still with a farm (a user given an account by an earlier, interrupted run).
    if (!dryRun) await users.updateMany({ farmId: { $exists: true } }, { $unset: { farmId: "" } });
    if (!dryRun && oldResets) await resets.deleteMany({ accountId: { $exists: false } });

    log(
      `${dryRun ? "Would give" : "Gave"} ${waiting.length} people accounts (${accountsMade} new), ` +
        `${oldInvites.length} invites their farms, and drop ${oldResets} old reset links.`,
    );
    return {
      users: waiting.length,
      accountsMade,
      unfarmedUsers,
      invites: oldInvites.length,
      resetsDropped: oldResets,
    };
  },
};
