import "server-only";

import { Types } from "mongoose";

import { adminAction } from "./audit";
import { HttpError } from "@/lib/auth/guard";
import { resetTwoStep } from "@/lib/auth/two-step";
import { connectDb } from "@/lib/db";
import { asPlatform } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { PasskeyModel } from "@/models/passkey";
import { UserModel } from "@/models/user";

/**
 * Which of these accounts have two-step sign-in on (an authenticator app or a passkey): for the
 * console's list of a business's people.
 */
export async function twoStepOn(accountIds: Types.ObjectId[]): Promise<Set<string>> {
  if (!accountIds.length) return new Set();
  const [withApp, withPasskey] = await Promise.all([
    AccountModel.find({ _id: { $in: accountIds }, totpEnabledAt: { $ne: null } }, { _id: 1 }).lean(),
    PasskeyModel.distinct("ownerId", { ownerType: "account", ownerId: { $in: accountIds } }),
  ]);
  return new Set([...withApp.map((a) => String(a._id)), ...withPasskey.map(String)]);
}

/**
 * For someone in a business who lost their phone and their backup codes, once support has checked
 * who they are: their authenticator, passkeys and backup codes go and every session ends, with a
 * reason, in the admin audit log. They sign in with their password and set it up again. It's the
 * person's sign-in, so it holds in every business they work in.
 */
export async function resetPersonTwoStep(businessId: string, userId: string, reason: unknown) {
  if (!Types.ObjectId.isValid(businessId) || !Types.ObjectId.isValid(userId))
    throw new HttpError(404, "not_found", "That person isn't in this business.");
  await connectDb();
  return asPlatform(async () => {
    const member = await UserModel.findOne({ _id: userId, businessId }, { accountId: 1, name: 1, email: 1 }).lean();
    if (!member) throw new HttpError(404, "not_found", "That person isn't in this business.");
    const accountId = String(member.accountId);
    const [account, passkeys] = await Promise.all([
      AccountModel.findById(accountId, { totpEnabledAt: 1 }).lean(),
      PasskeyModel.countDocuments({ ownerType: "account", ownerId: accountId }),
    ]);
    await adminAction(
      {
        action: "support.reply",
        kind: "reset_two_step",
        target: { businessId, type: "user", id: userId },
        reason: typeof reason === "string" ? reason : "",
        before: { authenticator: !!account?.totpEnabledAt, passkeys },
        after: { authenticator: false, passkeys: 0 },
      },
      async () => resetTwoStep(accountId),
    );
  });
}
