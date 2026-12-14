import { describe, expect, it } from "vitest";

import {
  acceptInvite,
  farmAccessFrom,
  inviteUser,
  listTeam,
  previewInvite,
  resendInvite,
  revokeInvite,
  updateMember,
} from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { hashToken } from "@/lib/auth/tokens";
import { createFarm } from "@/lib/businesses/service";
import { outbox } from "@/lib/email";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { CustomerModel } from "@/models/customer";
import { InviteModel } from "@/models/invite";
import { UserModel } from "@/models/user";
import { makeMember } from "@/test/actors";
import { makeFarm } from "@/test/farm";
import { setupTestDb } from "@/test/db";

setupTestDb();

const ORIGIN = "https://app.fowlex.com";

async function setup(name = "Fowlex Farms", email = "ada@fowlex.com") {
  const farm = await makeFarm({ name });
  const owner = await makeMember({ farmId: farm._id, email, name: "Ada", role: "owner", password: "ada-password-1" });
  const actor: CurrentUser = {
    id: owner.id,
    accountId: String(owner.accountId),
    businessId: String(farm.businessId),
    farmId: String(farm._id),
    access: { allFarms: true, farmIds: [] },
    name: "Ada",
    email: owner.email,
    role: "owner",
  };
  return { farm, owner, actor };
}

/** A business with three farms: north (its first), south and east. */
async function threeFarms() {
  const { farm, owner, actor } = await setup();
  const south = await createFarm(actor.businessId, { name: "South site" });
  const east = await createFarm(actor.businessId, { name: "East site" });
  return { owner, actor, north: String(farm._id), south: String(south._id), east: String(east._id) };
}

const tokenFor = (email: string) => {
  const mail = outbox().findLast((m) => m.to === email)!;
  return new URL(mail.text.match(/https?:\/\/\S+/)![0]).searchParams.get("token")!;
};

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: HttpError) => ({ status: e.status, code: e.code }),
  );

const memberOf = (actor: CurrentUser, email: string) =>
  UserModel.findOne({ businessId: actor.businessId, email }).lean();

describe("invites", () => {
  it("invites in the business's own name, the email and the page alike", async () => {
    const { actor } = await setup("Green Acres", "ada@ga.ng");
    await inviteUser(actor, { email: "musa@ga.ng", role: "staff" }, ORIGIN);
    const mail = outbox().findLast((m) => m.to === "musa@ga.ng")!;
    expect(mail.subject).toBe("Ada invited you to Green Acres");
    expect(mail.text).not.toContain("Fowlex Farms");
    expect(await previewInvite(tokenFor("musa@ga.ng"))).toMatchObject({ ok: true, businessName: "Green Acres" });
  });

  it("invites someone new who accepts once and joins with that role", async () => {
    const { actor } = await setup();
    await inviteUser(actor, { email: " Musa@Fowlex.com ", role: "manager" }, ORIGIN);
    const mail = outbox().findLast((m) => m.to === "musa@fowlex.com")!;
    expect(mail.subject).toBe("Ada invited you to Fowlex Farms");
    const token = tokenFor("musa@fowlex.com");

    expect(await previewInvite(token)).toMatchObject({
      ok: true,
      email: "musa@fowlex.com",
      role: "manager",
      invitedBy: "Ada",
      hasAccount: false,
    });

    const accepted = await acceptInvite(token, { name: "Musa Bello", password: "musa-password-1" });
    expect(accepted.ok).toBe(true);
    // One farm: they're on every farm, the next one included.
    expect(await memberOf(actor, "musa@fowlex.com")).toMatchObject({
      name: "Musa Bello",
      role: "manager",
      status: "active",
      allFarms: true,
    });
    expect(await AccountModel.findOne({ email: "musa@fowlex.com" }).lean()).toMatchObject({ name: "Musa Bello" });

    // A reused link is refused.
    expect(await previewInvite(token)).toEqual({ ok: false, reason: "used" });
    expect(await acceptInvite(token, { name: "Again", password: "another-password" })).toEqual({
      ok: false,
      reason: "invalid-link",
    });
  });

  it("checks a new person's name and password", async () => {
    const { actor } = await setup();
    await inviteUser(actor, { email: "musa@fowlex.com", role: "staff" }, ORIGIN);
    const token = tokenFor("musa@fowlex.com");
    expect(await acceptInvite(token, { name: "M", password: "musa-password-1" })).toEqual({
      ok: false,
      reason: "name",
    });
    expect(await acceptInvite(token, { name: "Musa", password: "short" })).toEqual({
      ok: false,
      reason: "weak-password",
    });
  });

  it("gives someone all farms, or only the farms chosen", async () => {
    const { actor, south, east } = await threeFarms();
    await inviteUser(actor, { email: "all@fowlex.com", role: "staff", allFarms: true }, ORIGIN);
    await inviteUser(actor, { email: "two@fowlex.com", role: "manager", farmIds: [east, south, east] }, ORIGIN);
    const team = await listTeam(actor);
    expect(team.invites.map((i) => [i.email, i.farms]).sort()).toEqual([
      ["all@fowlex.com", "All farms"],
      ["two@fowlex.com", "South site, East site"],
    ]);

    await acceptInvite(tokenFor("two@fowlex.com"), { name: "Tunde", password: "tunde-password-1" });
    const tunde = (await memberOf(actor, "two@fowlex.com"))!;
    expect(tunde.allFarms).toBe(false);
    // In the business's order, each once.
    expect(tunde.farmIds.map(String)).toEqual([south, east]);
  });

  it("refuses no farm, or a farm that isn't this business's", async () => {
    const { actor } = await threeFarms();
    const other = await makeFarm({ name: "Elsewhere" });
    expect(await refusal(inviteUser(actor, { email: "x@fowlex.com", role: "staff", farmIds: [] }, ORIGIN))).toEqual({
      status: 400,
      code: "invalid_farms",
    });
    expect(
      await refusal(inviteUser(actor, { email: "x@fowlex.com", role: "staff", farmIds: [String(other._id)] }, ORIGIN)),
    ).toEqual({ status: 400, code: "invalid_farms" });
    expect(await farmAccessFrom(actor.businessId, { farmIds: "nope" }).catch((e: HttpError) => e.code)).toBe(
      "invalid_farms",
    );
  });

  it("lets someone in another business join with that account's password, never without it", async () => {
    const { actor } = await setup();
    const elsewhere = await setup("Green Acres", "bola@green.ng");
    await inviteUser(actor, { email: "bola@green.ng", role: "finance" }, ORIGIN);
    const token = tokenFor("bola@green.ng");
    expect(await previewInvite(token)).toMatchObject({ ok: true, hasAccount: true });

    // A new name and password don't take the account over.
    expect(await acceptInvite(token, { name: "Impostor", password: "a-new-password-1" })).toEqual({
      ok: false,
      reason: "password",
    });
    expect(await acceptInvite(token, { password: "" })).toEqual({ ok: false, reason: "password" });
    expect(await memberOf(actor, "bola@green.ng")).toBeNull();

    const joined = await acceptInvite(token, { password: "ada-password-1" });
    expect(joined.ok).toBe(true);
    const member = (await memberOf(actor, "bola@green.ng"))!;
    expect(String(member.accountId)).toBe(elsewhere.actor.accountId);
    // The account's own name, whatever was typed; one account, two businesses.
    expect(member).toMatchObject({ name: "Ada", role: "finance" });
    expect(await AccountModel.countDocuments({ email: "bola@green.ng" })).toBe(1);
    expect(await UserModel.countDocuments({ email: "bola@green.ng" }).setOptions(ALL_BUSINESSES)).toBe(2);
  });

  it("lets someone signed in as the invited account join without typing a password", async () => {
    const { actor } = await setup();
    const elsewhere = await setup("Green Acres", "bola@green.ng");
    await inviteUser(actor, { email: "bola@green.ng", role: "staff" }, ORIGIN);
    const token = tokenFor("bola@green.ng");
    // Signed in as someone else proves nothing.
    expect(await acceptInvite(token, {}, { signedInAs: actor.accountId })).toEqual({
      ok: false,
      reason: "password",
    });
    expect((await acceptInvite(token, {}, { signedInAs: elsewhere.actor.accountId })).ok).toBe(true);
  });

  it("says when the account is locked or turned off", async () => {
    const { actor } = await setup();
    await setup("Green Acres", "bola@green.ng");
    await inviteUser(actor, { email: "bola@green.ng", role: "staff" }, ORIGIN);
    const token = tokenFor("bola@green.ng");
    await AccountModel.updateOne({ email: "bola@green.ng" }, { lockedUntil: new Date(Date.now() + 10 * 60_000) });
    expect(await acceptInvite(token, { password: "ada-password-1" })).toMatchObject({ ok: false, reason: "locked" });
    await AccountModel.updateOne({ email: "bola@green.ng" }, { lockedUntil: null, status: "disabled" });
    expect(await acceptInvite(token, { password: "ada-password-1" })).toEqual({ ok: false, reason: "disabled" });
    const account = (await AccountModel.findOne({ email: "bola@green.ng" }))!;
    expect(await acceptInvite(token, {}, { signedInAs: account.id })).toEqual({ ok: false, reason: "disabled" });
  });

  it("refuses to invite someone already in the business, and an invite that finds them already in it", async () => {
    const { actor } = await setup();
    expect(await refusal(inviteUser(actor, { email: "ada@fowlex.com", role: "staff" }, ORIGIN))).toEqual({
      status: 409,
      code: "already_member",
    });
    // Joined meanwhile, by another invite: an older link still out finds them in it.
    await inviteUser(actor, { email: "musa@fowlex.com", role: "staff" }, ORIGIN);
    await acceptInvite(tokenFor("musa@fowlex.com"), { name: "Musa", password: "musa-password-1" });
    await InviteModel.create({
      businessId: actor.businessId,
      email: "musa@fowlex.com",
      role: "manager",
      tokenHash: hashToken("second-token"),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await acceptInvite("second-token", { password: "musa-password-1" })).toEqual({
      ok: false,
      reason: "already-member",
    });
  });

  it("refuses an expired link", async () => {
    const { actor } = await setup();
    await inviteUser(actor, { email: "late@fowlex.com", role: "staff" }, ORIGIN);
    const token = tokenFor("late@fowlex.com");
    const eightDays = new Date(Date.now() + 8 * 24 * 60 * 60_000);
    expect(await acceptInvite(token, { name: "Late", password: "late-password-1" }, { now: eightDays })).toEqual({
      ok: false,
      reason: "invalid-link",
    });
    await InviteModel.updateMany({ businessId: actor.businessId }, { expiresAt: new Date(Date.now() - 1000) });
    expect(await previewInvite(token)).toEqual({ ok: false, reason: "expired" });
  });

  it("joins a customer to the portal, on no farm", async () => {
    const { actor } = await setup();
    const customer = await CustomerModel.create({
      businessId: actor.businessId,
      name: "Grill House",
      type: "restaurant",
      termsDays: 0,
    });
    await InviteModel.create({
      businessId: actor.businessId,
      email: "buyer@grill.ng",
      role: "customer",
      allFarms: true,
      customerId: customer._id,
      tokenHash: hashToken("portal-token"),
      expiresAt: new Date(Date.now() + 60_000),
    });
    const joined = await acceptInvite("portal-token", { name: "Buyer", password: "buyer-password-1" });
    expect(joined.ok).toBe(true);
    expect(await memberOf(actor, "buyer@grill.ng")).toMatchObject({ role: "customer", allFarms: false, farmIds: [] });
    expect(String((await CustomerModel.findById(customer._id).setOptions(ALL_BUSINESSES).lean())!.userId)).toBe(
      String(joined.ok && joined.user._id),
    );
  });

  it("cancels the old link when re-invited, resent or revoked", async () => {
    const { actor } = await setup();
    const { id } = await inviteUser(actor, { email: "tunde@fowlex.com", role: "staff" }, ORIGIN);
    const first = tokenFor("tunde@fowlex.com");
    await resendInvite(actor, id, ORIGIN);
    const second = tokenFor("tunde@fowlex.com");
    expect(second).not.toBe(first);
    expect(await previewInvite(first)).toEqual({ ok: false, reason: "invalid" });

    await inviteUser(actor, { email: "tunde@fowlex.com", role: "manager" }, ORIGIN);
    expect(await previewInvite(second)).toEqual({ ok: false, reason: "invalid" });
    const third = tokenFor("tunde@fowlex.com");
    expect((await listTeam(actor)).invites).toHaveLength(1);

    const [pending] = (await listTeam(actor)).invites;
    await revokeInvite(actor, pending.id);
    expect(await previewInvite(third)).toEqual({ ok: false, reason: "invalid" });
    expect((await listTeam(actor)).invites).toHaveLength(0);
    expect(await refusal(revokeInvite(actor, pending.id))).toMatchObject({ status: 404 });
    expect(await refusal(revokeInvite(actor, "nope"))).toMatchObject({ status: 404 });
    expect(await refusal(resendInvite(actor, "nope", ORIGIN))).toMatchObject({ status: 404 });
  });

  it("invites finance and sales, who show on the team with their role", async () => {
    const { actor } = await setup();
    await inviteUser(actor, { email: "ngozi@fowlex.com", role: "finance" }, ORIGIN);
    await inviteUser(actor, { email: "chidi@fowlex.com", role: "sales" }, ORIGIN);
    const team = await listTeam(actor);
    expect(team.invites.map((i) => [i.email, i.role]).sort()).toEqual([
      ["chidi@fowlex.com", "sales"],
      ["ngozi@fowlex.com", "finance"],
    ]);
  });

  it("won't invite to a portal role, or a bad email", async () => {
    const { actor } = await setup();
    expect(await refusal(inviteUser(actor, { email: "x@fowlex.com", role: "customer" }, ORIGIN))).toMatchObject({
      code: "invalid_role",
    });
    expect(await refusal(inviteUser(actor, { email: "not-an-email", role: "staff" }, ORIGIN))).toMatchObject({
      code: "invalid_email",
    });
  });
});

describe("the team", () => {
  it("lists the business's people with their role, farms and last sign-in, never another business's", async () => {
    const { actor, south, north } = await threeFarms();
    await makeMember({
      businessId: actor.businessId,
      email: "s@fowlex.com",
      name: "S",
      role: "staff",
      farmIds: [north, south],
    });
    await setup("Elsewhere", "stranger@else.ng");
    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { lastLoginAt: new Date("2026-12-01T10:00:00Z") });
    const team = await listTeam(actor);
    expect(team.farms.map((f) => f.name)).toEqual(["Fowlex Farms", "South site", "East site"]);
    expect(team.users.map((u) => [u.email, u.farms, u.isYou])).toEqual([
      ["ada@fowlex.com", "All farms", true],
      ["s@fowlex.com", "Fowlex Farms, South site", false],
    ]);
    expect(team.users[0].lastLoginAt).toBe("2026-12-01T10:00:00.000Z");
    expect(team.users[1].lastLoginAt).toBeNull();
  });
});

describe("updateMember", () => {
  it("never removes the last owner on every farm", async () => {
    const { actor, owner } = await setup();
    expect(await refusal(updateMember(actor, owner.id, { role: "manager" }))).toEqual({
      status: 409,
      code: "last_owner",
    });

    const second = await makeMember({ businessId: actor.businessId, email: "b@fowlex.com", name: "B", role: "owner" });
    expect(await refusal(updateMember(actor, second.id, { status: "disabled" }))).toBeNull();
    // B is off, so Ada is the last active owner again.
    expect(await refusal(updateMember(actor, owner.id, { role: "staff" }))).toEqual({
      status: 409,
      code: "last_owner",
    });
  });

  it("keeps an owner on every farm: the last one can't be given only some", async () => {
    const { actor, owner, north } = await threeFarms();
    expect(await refusal(updateMember(actor, owner.id, { allFarms: false, farmIds: [north] }))).toEqual({
      status: 409,
      code: "last_owner",
    });
    // An owner on some farms doesn't count towards it.
    const partial = await makeMember({
      businessId: actor.businessId,
      email: "p@fowlex.com",
      name: "P",
      role: "owner",
      farmIds: [north],
    });
    expect(await refusal(updateMember(actor, owner.id, { role: "manager" }))).toMatchObject({ code: "last_owner" });
    expect(await refusal(updateMember(actor, partial.id, { allFarms: true }))).toBeNull();
    expect(await refusal(updateMember(actor, owner.id, { role: "manager" }))).toBeNull();
  });

  it("changes a role or farms, or turns a membership off, and ends that person's sessions", async () => {
    const { actor, north, east } = await threeFarms();
    const musa = await makeMember({ businessId: actor.businessId, email: "m@fowlex.com", name: "M", role: "manager" });
    await updateMember(actor, musa.id, { role: "staff" });
    await updateMember(actor, musa.id, { allFarms: false, farmIds: [east, north] });
    await updateMember(actor, musa.id, { status: "disabled" });
    const after = (await UserModel.findOne({ _id: musa._id, businessId: actor.businessId }).lean())!;
    expect(after).toMatchObject({ role: "staff", status: "disabled", sessionVersion: 3, allFarms: false });
    // The same role on each of their farms: one role, one list.
    expect(after.farmIds.map(String)).toEqual([north, east]);
    await updateMember(actor, musa.id, { allFarms: true });
    expect((await UserModel.findById(musa._id).lean())!).toMatchObject({ allFarms: true, farmIds: [] });
  });

  it("refuses bad changes, turning yourself off, and another business's people", async () => {
    const { actor, owner } = await setup();
    expect(await refusal(updateMember(actor, owner.id, { status: "disabled" }))).toMatchObject({ code: "self" });
    expect(await refusal(updateMember(actor, owner.id, { role: "customer" }))).toMatchObject({ code: "invalid_role" });
    expect(await refusal(updateMember(actor, owner.id, { status: "gone" }))).toMatchObject({ code: "invalid_status" });
    expect(await refusal(updateMember(actor, "nope", { role: "staff" }))).toMatchObject({ status: 404 });
    const other = await makeFarm({ name: "Other" });
    const stranger = await makeMember({ farmId: other._id, email: "s@other.com", name: "S", role: "staff" });
    expect(await refusal(updateMember(actor, stranger.id, { role: "manager" }))).toMatchObject({ status: 404 });
  });
});
