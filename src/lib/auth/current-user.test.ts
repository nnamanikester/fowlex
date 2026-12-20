import { SignJWT } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getCurrentUser, requireUser } from "./current-user";
import { SESSION_COOKIE, signSession } from "./jwt";
import { makeFarm } from "@/test/farm";
import { createFarm } from "@/lib/businesses/service";
import { FARM_COOKIE, NO_FARM } from "@/lib/farms/view";
import { AccountModel } from "@/models/account";
import { UserModel } from "@/models/user";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

// The request's cookies, and redirect() as Next throws it.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
}));
const cacheLife = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

type Member = Awaited<ReturnType<typeof makeMember>>;

async function signIn(member: Member) {
  const account = (await AccountModel.findById(member.accountId).lean())!;
  jar.set(
    SESSION_COOKIE,
    await signSession({
      userId: member.id,
      accountId: String(member.accountId),
      sessionVersion: account.sessionVersion,
      memberVersion: member.sessionVersion,
      role: member.role,
    }),
  );
}

async function signedIn(overrides: Partial<Parameters<typeof makeMember>[0]> = {}) {
  const farm = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({
    farmId: farm._id,
    email: "ada@fowlex.com",
    name: "Ada",
    role: "manager",
    ...overrides,
  });
  await signIn(user);
  return user;
}

describe("the farm someone is on", () => {
  it("is the one chosen in the switcher, if it's one of theirs, else the whole business for an owner", async () => {
    const user = await signedIn({ role: "owner" });
    const north = String((await UserModel.db.collection("farms").findOne({ businessId: user.businessId }))!._id);
    // One farm: nothing to add up, so the farm itself.
    expect(await getCurrentUser()).toMatchObject({ farmId: north, allFarms: false });
    const south = await createFarm(String(user.businessId), { name: "South site" });
    // Two, and nothing chosen yet: the whole business first.
    expect(await getCurrentUser()).toMatchObject({ farmId: north, allFarms: true });

    jar.set(FARM_COOKIE, String(south._id));
    expect(await getCurrentUser()).toMatchObject({ farmId: String(south._id), allFarms: false });
    jar.set(FARM_COOKIE, "all");
    expect(await getCurrentUser()).toMatchObject({ farmId: north, allFarms: true });
  });

  it("is never a farm they don't work on: a manager on two of three farms", async () => {
    const farm = await makeFarm({ name: "North site" });
    const businessId = String(farm.businessId);
    const south = await createFarm(businessId, { name: "South site" });
    const east = await createFarm(businessId, { name: "East site" });
    const manager = await makeMember({
      businessId,
      email: "musa@fowlex.com",
      name: "Musa",
      role: "manager",
      allFarms: false,
      farmIds: [farm._id, south._id],
    });
    await signIn(manager);
    jar.set(FARM_COOKIE, String(east._id));
    expect(await getCurrentUser()).toMatchObject({
      farmId: String(farm._id),
      allFarms: false,
      access: { allFarms: false, farmIds: [String(farm._id), String(south._id)] },
    });
    jar.set(FARM_COOKIE, "all");
    expect((await getCurrentUser())!.allFarms).toBe(false);
    jar.set(FARM_COOKIE, String(south._id));
    expect((await getCurrentUser())!.farmId).toBe(String(south._id));
  });

  it("is no farm for a customer, or someone whose farms have all closed", async () => {
    const customer = await signedIn({ role: "customer", email: "buyer@grill.ng" });
    expect(await getCurrentUser()).toMatchObject({ id: customer.id, farmId: NO_FARM, noFarm: true });
  });
});

describe("getCurrentUser", () => {
  it("is null without a session cookie, or with a forged one", async () => {
    expect(await getCurrentUser()).toBeNull();
    jar.set(SESSION_COOKIE, "not-a-token");
    expect(await getCurrentUser()).toBeNull();
  });

  it("is the signed-in person, without secrets", async () => {
    const user = await signedIn();
    const farm = (await UserModel.db.collection("farms").findOne({ businessId: user.businessId }))!;
    expect(await getCurrentUser()).toEqual({
      id: user.id,
      accountId: String(user.accountId),
      businessId: String(user.businessId),
      farmId: String(farm._id),
      allFarms: false,
      noFarm: false,
      access: { allFarms: true, farmIds: [] },
      name: "Ada",
      email: "ada@fowlex.com",
      role: "manager",
      onHomeScreen: false,
      photoAt: null,
    });
  });

  it("knows when they've opened Fowlex from a phone's home screen", async () => {
    const user = await signedIn();
    await AccountModel.updateOne({ _id: user.accountId }, { $set: { homeScreenAt: new Date() } });
    expect(await getCurrentUser()).toMatchObject({ onHomeScreen: true });
  });

  it("ends at once when the membership is turned off or changed, or the account's version moves on", async () => {
    const user = await signedIn();
    await UserModel.updateOne({ _id: user._id, businessId: user.businessId }, { $inc: { sessionVersion: 1 } });
    expect(await getCurrentUser()).toBeNull();

    await signIn((await UserModel.findById(user._id).setOptions({ allBusinesses: true }))!);
    expect(await getCurrentUser()).not.toBeNull();
    await AccountModel.updateOne({ _id: user.accountId }, { $inc: { sessionVersion: 1 } });
    expect(await getCurrentUser()).toBeNull();

    jar.clear();
    await UserModel.deleteMany({ businessId: user.businessId });
    await AccountModel.deleteMany({});
    await signedIn({ status: "disabled" });
    expect(await getCurrentUser()).toBeNull();
  });

  it("ends when the account is turned off, and never mixes one account's session with another's", async () => {
    const user = await signedIn();
    await AccountModel.updateOne({ _id: user.accountId }, { status: "disabled" });
    expect(await getCurrentUser()).toBeNull();
    await AccountModel.updateOne({ _id: user.accountId }, { status: "active" });
    // A token naming another account for this membership is refused.
    jar.set(
      SESSION_COOKIE,
      await signSession({
        userId: user.id,
        accountId: "6b0000000000000000000001",
        sessionVersion: 0,
        memberVersion: 0,
        role: "manager",
      }),
    );
    expect(await getCurrentUser()).toBeNull();
  });

  it("keeps a session made before accounts working", async () => {
    const user = await signedIn();
    const old = await new SignJWT({ sv: 0, role: "manager" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setExpirationTime("1d")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    jar.set(SESSION_COOKIE, old);
    expect((await getCurrentUser())?.id).toBe(user.id);
  });

  it("is null for a membership, or an account, that no longer exists", async () => {
    const user = await signedIn();
    await AccountModel.deleteOne({ _id: user.accountId });
    expect(await getCurrentUser()).toBeNull();
    await UserModel.deleteOne({ _id: user._id, businessId: user.businessId });
    expect(await getCurrentUser()).toBeNull();
  });
});

describe("requireUser", () => {
  it("returns the user, or redirects through the route that clears the cookie", async () => {
    await expect(requireUser()).rejects.toThrow("REDIRECT /api/auth/session/expired");
    await signedIn();
    expect((await requireUser()).name).toBe("Ada");
  });
});

describe("in production", () => {
  it("uses the private-cached lookup with the session profile, with the same answer", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { getCurrentUser: production } = await import("./current-user");
    const user = await signedIn();
    expect((await production())?.id).toBe(user.id);
    expect(cacheLife).toHaveBeenCalledWith("session");
    vi.unstubAllEnvs();
  });
});
