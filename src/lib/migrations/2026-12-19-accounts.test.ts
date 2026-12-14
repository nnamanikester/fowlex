import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { accountsMigration } from "./2026-12-19-accounts";
import { setupTestDb } from "@/test/db";

setupTestDb();

const db = () => mongoose.connection;
const run = (dryRun = false) => accountsMigration.up({ dryRun, log: () => {} });

/** A database as it was: users on a farm with their passwords, a waiting invite, a reset link. */
async function before() {
  const businessId = new Types.ObjectId();
  const farmId = new Types.ObjectId();
  const users = db().collection("users");
  await users.dropIndexes().catch(() => undefined);
  // The old rule: one user per email, found by farm.
  await users.createIndex({ email: 1 }, { unique: true });
  await users.createIndex({ farmId: 1 });
  await db()
    .collection("invites")
    .dropIndexes()
    .catch(() => undefined);
  await db().collection("invites").createIndex({ farmId: 1 });
  const lockedUntil = new Date("2026-12-18T10:00:00Z");
  const old = (email: string, role: string, extra: object = {}) => ({
    _id: new Types.ObjectId(),
    businessId,
    farmId,
    email,
    name: email.split("@")[0],
    role,
    status: "active",
    passwordHash: `hash-of-${email}`,
    sessionVersion: 3,
    failedLogins: 0,
    lockedUntil: null,
    lastLoginAt: null,
    deletedAt: null,
    ...extra,
  });
  const people = [
    old("ada@fowlex.com", "owner", { lockedUntil, failedLogins: 2 }),
    old("ngozi@fowlex.com", "finance"),
    old("musa@fowlex.com", "manager"),
    old("kemi@fowlex.com", "staff", { status: "disabled" }),
    old("chidi@fowlex.com", "sales"),
    old("buyer@grill.ng", "customer"),
  ];
  await users.insertMany(people);
  const invites = db().collection("invites");
  await invites.insertMany([
    { businessId, farmId, email: "tunde@fowlex.com", role: "staff", tokenHash: "t1", deletedAt: null },
    { businessId, farmId, email: "bola@fowlex.com", role: "owner", tokenHash: "t2", deletedAt: null },
  ]);
  await db()
    .collection("passwordresets")
    .insertOne({ userId: people[0]._id, farmId, tokenHash: "r1", expiresAt: new Date(), usedAt: null });
  return { businessId, farmId, people, lockedUntil };
}

const byEmail = async (email: string) => (await db().collection("users").findOne({ email }))!;

describe("one login, several businesses", () => {
  it("counts what it would change on a dry run, and changes nothing", async () => {
    await before();
    const snapshot = JSON.stringify(await db().collection("users").find().toArray());
    expect(await run(true)).toEqual({ users: 6, accountsMade: 6, unfarmedUsers: 6, invites: 2, resetsDropped: 1 });
    expect(JSON.stringify(await db().collection("users").find().toArray())).toBe(snapshot);
    expect(await db().collection("accounts").countDocuments()).toBe(0);
  });

  it("gives each person an account with their password and sessions, and their farms by role", async () => {
    const { farmId, people, lockedUntil } = await before();
    await run();

    const ada = await byEmail("ada@fowlex.com");
    const account = (await db().collection("accounts").findOne({ _id: ada.accountId }))!;
    // Same password, lock and session version: nobody signs in again or sets a new password.
    expect(account).toMatchObject({
      email: "ada@fowlex.com",
      passwordHash: "hash-of-ada@fowlex.com",
      sessionVersion: 3,
      failedLogins: 2,
      lockedUntil,
      status: "active",
    });
    // The user keeps its id (customers, records and the log still name it), and its own session version.
    expect(String(ada._id)).toBe(String(people[0]._id));
    expect(ada).toMatchObject({ sessionVersion: 3, allFarms: true, farmIds: [] });
    for (const field of ["farmId", "passwordHash", "failedLogins", "lockedUntil", "lastLoginAt"])
      expect(ada).not.toHaveProperty(field);

    for (const email of ["ngozi@fowlex.com", "musa@fowlex.com"])
      expect(await byEmail(email)).toMatchObject({ allFarms: true, farmIds: [] });
    for (const email of ["kemi@fowlex.com", "chidi@fowlex.com"])
      expect(await byEmail(email)).toMatchObject({ allFarms: false, farmIds: [farmId] });
    // Turned off stays off, in this business.
    expect((await byEmail("kemi@fowlex.com")).status).toBe("disabled");
    expect(await byEmail("buyer@grill.ng")).toMatchObject({ allFarms: false, farmIds: [] });
    expect(await db().collection("accounts").countDocuments()).toBe(6);
  });

  it("gives waiting invites their farms, drops old reset links and the old indexes", async () => {
    const { farmId } = await before();
    await run();
    const invites = db().collection("invites");
    expect(await invites.findOne({ tokenHash: "t1" })).toMatchObject({ allFarms: false, farmIds: [farmId] });
    expect(await invites.findOne({ tokenHash: "t2" })).toMatchObject({ allFarms: true, farmIds: [] });
    expect(await invites.countDocuments({ farmId: { $exists: true } })).toBe(0);
    expect(await db().collection("passwordresets").countDocuments()).toBe(0);
    const keys = (await db().collection("users").indexes()).map((i) => Object.keys(i.key).join());
    expect(keys).not.toContain("email");
    expect(keys).not.toContain("farmId");
    expect((await invites.indexes()).map((i) => Object.keys(i.key).join())).not.toContain("farmId");
  });

  it("is one account for one email, and safe to run again", async () => {
    const { businessId } = await before();
    await run();
    // A user the first run missed (written by older code meanwhile), with an email that has an account.
    await db().collection("users").insertOne({
      businessId,
      farmId: new Types.ObjectId(),
      email: "Ada@Fowlex.com ",
      name: "Ada again",
      role: "staff",
      deletedAt: null,
    });
    expect(await run()).toMatchObject({ users: 1, accountsMade: 0, unfarmedUsers: 1 });
    const accounts = await db().collection("accounts").find({ email: "ada@fowlex.com" }).toArray();
    expect(accounts).toHaveLength(1);
    expect(await db().collection("users").countDocuments({ accountId: accounts[0]._id })).toBe(2);
    expect(await run()).toEqual({ users: 0, accountsMade: 0, unfarmedUsers: 0, invites: 0, resetsDropped: 0 });
  });

  it("runs on an empty database", async () => {
    expect(await run()).toEqual({ users: 0, accountsMade: 0, unfarmedUsers: 0, invites: 0, resetsDropped: 0 });
  });
});
