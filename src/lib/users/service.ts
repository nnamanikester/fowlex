import "server-only";

import { Types } from "mongoose";

import { runAs, setActor } from "@/lib/audit/context";
import { ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { logEvent } from "@/lib/audit/events";
import type { CurrentUser } from "@/lib/auth/current-user";
import { hashPassword } from "@/lib/auth/hash";
import { HttpError } from "@/lib/auth/guard";
import { requireLimit } from "@/lib/plans/guard";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { checkPassword, normaliseEmail } from "@/lib/auth/service";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { connectDb, withTransaction } from "@/lib/db";
import { farmBrand, sendTemplate } from "@/lib/emails/send";
import { teamInvite } from "@/lib/emails/templates";
import { farmOptions } from "@/lib/farms/options";
import { describeAccess, type FarmAccess } from "@/lib/farms/view";
import { type AccountDocument, AccountModel } from "@/models/account";
import { requireConfirmedEmail } from "@/lib/onboarding/email";
import { InviteModel } from "@/models/invite";
import { CustomerModel } from "@/models/customer";
import { type UserDocument, UserModel } from "@/models/user";

export const INVITE_DAYS = 7;

/** Roles an owner can invite into the dashboard. Customers are invited from their customer page (6.7). */
export const TEAM_ROLES = ["owner", "manager", "finance", "sales", "staff"] as const satisfies readonly Role[];
type TeamRole = (typeof TEAM_ROLES)[number];

const isTeamRole = (role: unknown): role is TeamRole => TEAM_ROLES.includes(role as TeamRole);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A membership's farms, as the rules read them. */
export const accessOf = (m: { allFarms?: boolean | null; farmIds?: unknown[] | null }): FarmAccess => ({
  allFarms: !!m.allFarms,
  farmIds: (m.farmIds ?? []).map(String),
});

/**
 * The farms someone is given, checked: every farm, or some of the business's working farms (at
 * least one). With one farm there's nothing to choose: it's every farm, so the next one is theirs too.
 */
export async function farmAccessFrom(
  businessId: string,
  input: { allFarms?: unknown; farmIds?: unknown },
): Promise<FarmAccess> {
  const farms = await farmOptions(businessId);
  if (farms.length < 2 || input.allFarms === true) return { allFarms: true, farmIds: [] };
  const chosen = Array.isArray(input.farmIds) ? [...new Set(input.farmIds.map(String))] : [];
  if (!chosen.length) throw new HttpError(400, "invalid_farms", "Choose at least one farm, or all farms.", "farms");
  if (chosen.some((id) => !farms.some((f) => f.id === id)))
    throw new HttpError(400, "invalid_farms", "Choose from this business's farms.", "farms");
  // In the business's order, so the first is the one they open on.
  return { allFarms: false, farmIds: farms.filter((f) => chosen.includes(f.id)).map((f) => f.id) };
}

/** Everyone in the business and every invite still waiting, for the users page, with the farms to give. */
/** Where a person's photo is served (`/api/users/<membership>/photo`), or null with none. */
export const photoUrl = (membershipId: string, photoAt: Date | null | undefined) =>
  photoAt ? `/api/users/${membershipId}/photo?v=${photoAt.getTime()}` : null;

export async function listTeam(actor: CurrentUser) {
  await connectDb();
  const [users, invites, farms] = await Promise.all([
    UserModel.find({ businessId: actor.businessId, role: { $in: TEAM_ROLES } })
      .sort({ createdAt: 1 })
      .lean(),
    InviteModel.find({
      businessId: actor.businessId,
      acceptedAt: null,
      revokedAt: null,
      role: { $in: TEAM_ROLES },
    })
      .sort({ createdAt: -1 })
      .lean(),
    farmOptions(actor.businessId),
  ]);
  // When each last signed in is their account's (one sign-in, whichever business they open).
  const accounts = await AccountModel.find(
    { _id: { $in: users.map((u) => u.accountId) } },
    { lastLoginAt: 1, photoAt: 1 },
  ).lean();
  const lastLogin = new Map(accounts.map((a) => [String(a._id), a.lastLoginAt]));
  const photoAt = new Map(accounts.map((a) => [String(a._id), a.photoAt]));
  // Inviters are owners on this team: name them from the list above rather than a second query.
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return {
    farms,
    users: users.map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role as TeamRole,
      status: u.status,
      access: accessOf(u),
      farms: describeAccess(accessOf(u), farms),
      lastLoginAt: lastLogin.get(String(u.accountId))?.toISOString() ?? null,
      isYou: String(u._id) === actor.id,
      photo: photoUrl(String(u._id), photoAt.get(String(u.accountId))),
    })),
    invites: invites.map((i) => ({
      id: String(i._id),
      email: i.email,
      role: i.role as TeamRole,
      farms: describeAccess(accessOf(i), farms),
      invitedBy: (i.createdBy && names.get(String(i.createdBy))) ?? null,
      sentAt: i.createdAt.toISOString(),
      expired: i.expiresAt < new Date(),
    })),
  };
}

export type Team = Awaited<ReturnType<typeof listTeam>>;

/**
 * Invites `email` to join with `role` on every farm or the farms chosen, and emails the link. An
 * earlier invite to the same email stops working. Someone already in the business can't be invited
 * again; someone with a Fowlex account in another business can (they join with that password).
 */
export async function inviteUser(
  actor: CurrentUser,
  input: { email: string; role: string; allFarms?: unknown; farmIds?: unknown },
  origin: string,
) {
  const email = normaliseEmail(input.email);
  if (!EMAIL.test(email)) throw new HttpError(400, "invalid_email", "Enter a valid email, like musa@fowlex.com.");
  if (!isTeamRole(input.role)) throw new HttpError(400, "invalid_role", "Choose owner, manager or staff.");
  // Someone who just signed up proves their own email before bringing anyone else in.
  await requireConfirmedEmail(actor.accountId, "invite people");
  await connectDb();
  const access = await farmAccessFrom(actor.businessId, input);
  if (await UserModel.exists({ businessId: actor.businessId, email }))
    throw new HttpError(409, "already_member", `${email} is already in this business.`);
  // One more person, unless this replaces their earlier invite.
  await requireLimit("team", actor.businessId, { email });

  const now = new Date();
  await InviteModel.updateMany(
    { businessId: actor.businessId, email, acceptedAt: null, revokedAt: null },
    { revokedAt: now },
  );
  const token = newToken();
  const invite = await InviteModel.create({
    businessId: actor.businessId,
    createdBy: actor.id,
    email,
    role: input.role,
    ...access,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60_000),
  });
  await sendInviteEmail(actor, email, input.role, token, origin);
  return { id: String(invite._id) };
}

/** Sends a fresh link for a waiting invite (the old link stops working), with another seven days. */
export async function resendInvite(actor: CurrentUser, inviteId: string, origin: string) {
  await connectDb();
  const invite = Types.ObjectId.isValid(inviteId)
    ? await InviteModel.findOne({ _id: inviteId, businessId: actor.businessId, acceptedAt: null, revokedAt: null })
    : null;
  if (!invite) throw new HttpError(404, "not_found", "That invite has been accepted or cancelled.");
  const token = newToken();
  invite.tokenHash = hashToken(token);
  invite.expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60_000);
  await invite.save();
  await sendInviteEmail(actor, invite.email, invite.role as Role, token, origin);
}

export async function revokeInvite(actor: CurrentUser, inviteId: string) {
  await connectDb();
  const result = Types.ObjectId.isValid(inviteId)
    ? await InviteModel.updateOne(
        { _id: inviteId, businessId: actor.businessId, acceptedAt: null, revokedAt: null },
        { revokedAt: new Date() },
      )
    : { modifiedCount: 0 };
  if (!result.modifiedCount) throw new HttpError(404, "not_found", "That invite has been accepted or cancelled.");
}

async function sendInviteEmail(actor: CurrentUser, email: string, role: Role, token: string, origin: string) {
  const brand = await farmBrand(actor.businessId, origin);
  await sendTemplate(
    actor.businessId,
    email,
    teamInvite({
      inviter: actor.name,
      farm: brand.name,
      role: ROLE_LABELS[role],
      link: `${origin}/auth/invite?token=${token}`,
      days: INVITE_DAYS,
    }),
    { origin },
  );
}

/** A link that can still be used: not accepted, cancelled or out of date. */
const usable = (token: string, now: Date) => ({
  tokenHash: hashToken(token),
  acceptedAt: null,
  revokedAt: null,
  expiresAt: { $gt: now },
});

/**
 * What the invite page shows, or why the link doesn't work. `hasAccount`: the email already signs
 * in to Fowlex (another business), so joining asks for that password rather than a new one.
 */
export async function previewInvite(token: string) {
  await connectDb();
  // The link names the invite, and so the business.
  const invite = await InviteModel.findOne({ tokenHash: hashToken(token) })
    .setOptions(ALL_BUSINESSES)
    .lean();
  if (!invite || invite.revokedAt) return { ok: false, reason: "invalid" } as const;
  if (invite.acceptedAt) return { ok: false, reason: "used" } as const;
  if (invite.expiresAt < new Date()) return { ok: false, reason: "expired" } as const;
  return inBusiness(invite.businessId, async () => {
    const [inviter, brand, account] = await Promise.all([
      invite.createdBy ? UserModel.findById(invite.createdBy, { name: 1 }).lean() : null,
      farmBrand(String(invite.businessId)),
      AccountModel.exists({ email: invite.email }),
    ]);
    return {
      ok: true,
      email: invite.email,
      role: invite.role as Role,
      invitedBy: inviter?.name ?? null,
      // The business, as its invite email named it.
      businessName: brand.name,
      hasAccount: !!account,
    } as const;
  });
}

export type AcceptResult =
  | { ok: true; user: UserDocument; account: AccountDocument }
  | {
      ok: false;
      reason: "invalid-link" | "weak-password" | "name" | "password" | "locked" | "disabled" | "already-member";
      minutes?: number;
    };

/**
 * Accepts an invite, once, before it expires: the person joins the business with the invited role
 * and farms. Someone new sets their name and password, making their account. Someone who already
 * signs in to Fowlex (another business) proves it's them: with that account's password, or by
 * being signed in as it (`signedInAs`). An invite never takes over an account without that.
 */
export async function acceptInvite(
  token: string,
  input: { name?: string; password?: string },
  { signedInAs, now = new Date() }: { signedInAs?: string | null; now?: Date } = {},
): Promise<AcceptResult> {
  await connectDb();
  const found = await InviteModel.findOne(usable(token, now)).setOptions(ALL_BUSINESSES).lean();
  if (!found) return { ok: false, reason: "invalid-link" };

  let account = await AccountModel.findOne({ email: found.email });
  let passwordHash: string | null = null;
  const name = (input.name ?? "").trim();
  if (account) {
    if (String(account._id) !== signedInAs) {
      const checked = await checkPassword(found.email, input.password ?? "", now);
      if (!checked.ok)
        return checked.reason === "locked"
          ? { ok: false, reason: "locked", minutes: checked.minutes }
          : { ok: false, reason: checked.reason === "disabled" ? "disabled" : "password" };
    } else if (account.status !== "active") return { ok: false, reason: "disabled" };
    if (await UserModel.exists({ businessId: found.businessId, accountId: account._id }).setOptions(ALL_BUSINESSES))
      return { ok: false, reason: "already-member" };
  } else {
    const password = input.password ?? "";
    if (name.length < 2 || name.length > 80) return { ok: false, reason: "name" };
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return { ok: false, reason: "weak-password" };
    passwordHash = await hashPassword(password);
  }

  // Joining is the new person's own doing: the membership and the invite it used are logged as theirs.
  const userId = new Types.ObjectId();
  const who = account?.name ?? name;
  try {
    const joined = await runAs({ id: String(userId), name: who }, async () =>
      withTransaction(async (session) => {
        const invite = await InviteModel.findOneAndUpdate(
          usable(token, now),
          { acceptedAt: now },
          { session, ...ALL_BUSINESSES },
        );
        if (!invite) return { ok: false, reason: "invalid-link" } as const;
        if (invite.role === "customer") setActor({ id: String(userId), name: who, origin: "customer" });
        // The link came to their email, so following it proves the address is theirs.
        account ??= (
          await AccountModel.create(
            [{ email: invite.email, name, passwordHash, lastLoginAt: now, emailConfirmedAt: now }],
            { session },
          )
        )[0];
        if (account.emailConfirmedAt === null)
          await AccountModel.updateOne({ _id: account._id }, { $set: { emailConfirmedAt: now } }, { session });
        const customer = invite.role === "customer";
        const [user] = await UserModel.create(
          [
            {
              _id: userId,
              businessId: invite.businessId,
              accountId: account._id,
              createdBy: invite.createdBy,
              email: account.email,
              name: account.name,
              role: invite.role,
              allFarms: !customer && invite.allFarms,
              farmIds: customer ? [] : invite.farmIds,
            },
          ],
          { session },
        );
        // A customer's login sees that customer in the portal.
        if (invite.customerId)
          await CustomerModel.updateOne(
            { _id: invite.customerId, businessId: invite.businessId },
            { $set: { userId: user._id } },
            { session },
          );
        return { ok: true, user, account } as const;
      }),
    );
    if (joined.ok) await inBusiness(joined.user.businessId, () => logEvent("joined", joined.user));
    return joined;
  } catch (error) {
    // Someone made the same account, or joined the same business, at the same moment.
    if ((error as { code?: number }).code === 11000) return { ok: false, reason: "invalid-link" };
    throw error;
  }
}

/**
 * How many active owners on every farm would remain if `userId` stopped being one: the business
 * always keeps one who can reach all of it.
 */
async function ownersWithout(businessId: string, userId: Types.ObjectId | string) {
  return UserModel.countDocuments({
    businessId,
    role: "owner",
    status: "active",
    allFarms: true,
    _id: { $ne: userId },
  });
}

/**
 * Changes someone's role, their farms (the role is the same on each), or turns their membership
 * off or on. Their sessions in this business end, so the change applies at once. The business
 * always keeps at least one active owner on every farm, and nobody turns themselves off.
 */
export async function updateMember(
  actor: CurrentUser,
  userId: string,
  change: { role?: string; status?: string; allFarms?: unknown; farmIds?: unknown },
) {
  if (change.role !== undefined && !isTeamRole(change.role))
    throw new HttpError(400, "invalid_role", "Choose owner, manager or staff.");
  if (change.status !== undefined && change.status !== "active" && change.status !== "disabled")
    throw new HttpError(400, "invalid_status", "Status is active or disabled.");
  await connectDb();
  const user = Types.ObjectId.isValid(userId)
    ? await UserModel.findOne({ _id: userId, businessId: actor.businessId, role: { $in: TEAM_ROLES } })
    : null;
  if (!user) throw new HttpError(404, "not_found", "That person isn't on your team.");
  const farmsChange = change.allFarms !== undefined || change.farmIds !== undefined;
  const access = farmsChange ? await farmAccessFrom(actor.businessId, change) : null;

  if (change.status === "disabled" && user.id === actor.id)
    throw new HttpError(400, "self", "You can't turn off your own account.");
  const losesOwner =
    user.role === "owner" &&
    user.status === "active" &&
    user.allFarms &&
    ((change.role !== undefined && change.role !== "owner") ||
      change.status === "disabled" ||
      (access !== null && !access.allFarms));
  if (losesOwner && (await ownersWithout(actor.businessId, user._id)) === 0)
    throw new HttpError(
      409,
      "last_owner",
      "The business needs at least one owner on every farm. Make someone else one first.",
    );

  if (change.role !== undefined) user.role = change.role;
  if (change.status !== undefined) user.status = change.status as "active" | "disabled";
  if (access) {
    user.allFarms = access.allFarms;
    user.farmIds = access.farmIds.map((id) => new Types.ObjectId(id));
  }
  user.sessionVersion += 1;
  await user.save();
}
