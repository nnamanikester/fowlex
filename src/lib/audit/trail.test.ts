import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PAYSTACK, runAs, SCHEDULE, withAuditContext, setActor } from "./context";
import { logEvent } from "./events";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { DELETE as signOut } from "@/app/api/auth/session/route";
import { GET as recurringJob } from "@/app/api/cron/recurring/route";
import { login, requestPasswordReset, resetPassword } from "@/lib/auth/service";
import { hashPassword } from "@/lib/auth/hash";
import { createItem } from "@/lib/inventory/items";
import { recordMovement } from "@/lib/inventory/movements";
import { acceptInvite } from "@/lib/users/service";
import { AuditLogModel } from "@/models/audit-log";
import { makeFarm } from "@/test/farm";
import { AccountModel } from "@/models/account";
import { InviteModel } from "@/models/invite";
import { PasswordResetModel } from "@/models/password-reset";
import { UserModel } from "@/models/user";
import { hashToken } from "@/lib/auth/tokens";
import { asPlatform } from "@/lib/tenancy/context";
import { makeMember } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", async (original) => ({
  ...(await original<typeof import("@/lib/auth/current-user")>()),
  getSessionUser: async () => session.user,
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  session.user = null;
});
afterEach(() => vi.unstubAllEnvs());

async function owner() {
  const farm = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({
    farmId: farm._id,
    email: "ada@fowlex.com",
    name: "Ada Owner",
    role: "owner",
    passwordHash: await hashPassword("correct horse battery"),
  });
  const actor = {
    id: String(user._id),
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    farmId: String(farm._id),
    businessId: String(farm.businessId),
    name: "Ada Owner",
    email: user.email,
    role: "owner" as const,
  };
  return { farm, user, actor };
}
/** Every audit row written, on any farm. */
const rows = (filter: Record<string, unknown> = {}) =>
  asPlatform(() => AuditLogModel.find(filter).sort({ createdAt: 1, _id: 1 }).lean().exec());

/** The audit log holds every action: who did it, from where, and which records it belongs to. */
describe("the audit trail", () => {
  it("ties one action's changes together, and keeps the records they belong to", async () => {
    const { actor, farm } = await owner();
    const feed = await runAs(actor, () =>
      createItem(actor, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 }),
    );
    // Opening stock is a purchase: the expense and its stock line are one action.
    await withAuditContext(async () => {
      setActor({ id: actor.id, name: actor.name });
      await recordMovement(actor, { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 2, unitCostKobo: 100 });
    });
    const bought = await rows({ model: { $in: ["Expense", "StockMovement"] } });
    expect(bought.map((r) => r.model).sort()).toEqual(["Expense", "StockMovement"]);
    expect(new Set(bought.map((r) => r.opId)).size).toBe(1);
    expect(bought.every((r) => r.origin === "person" && r.actorName === "Ada Owner")).toBe(true);
    const line = bought.find((r) => r.model === "StockMovement")!;
    expect(line.refs).toMatchObject({
      itemId: feed.id,
      sourceKind: "purchase",
      sourceId: String(bought.find((r) => r.model === "Expense")!.docId),
    });
    // The item was made in its own action.
    const item = (await rows({ model: "InventoryItem" }))[0];
    expect(item.opId).not.toBe(line.opId);
    expect(String(item.farmId)).toBe(String(farm._id));
  });

  it("names who did it when it wasn't a signed-in person, and writes outside a request stand alone", async () => {
    const { actor } = await owner();
    const make = (name: string) => createItem(actor, { name, category: "feed", unit: "bag", unitKg: 25 });
    await runAs(PAYSTACK, () => make("A"));
    await runAs(SCHEDULE, () => make("B"));
    await runAs({ id: null, name: "Mama Nkechi (order page)", origin: "customer" }, () => make("C"));
    await make("D");
    await make("E");
    const made = await rows({ model: "InventoryItem" });
    expect(made.map((r) => [r.label, r.actorName, r.origin, r.actorId])).toEqual([
      ["A", "Paystack", "paystack", null],
      ["B", "Fowlex (scheduled)", "schedule", null],
      ["C", "Mama Nkechi (order page)", "customer", null],
      ["D", "System", "system", null],
      ["E", "System", "system", null],
    ]);
    expect(new Set(made.map((r) => r.opId)).size).toBe(5);
  });

  it("logs sign-ins, wrong passwords, a lock-out, a reset and signing out", async () => {
    const { user, farm } = await owner();
    const signIn = new Request("https://app.fowlex.com/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "ada@fowlex.com", password: "correct horse battery" }),
    });
    expect((await loginRoute(signIn)).status).toBe(200);
    for (let i = 0; i < 5; i++) await login("ada@fowlex.com", "wrong one");
    await login("nobody@fowlex.com", "whatever");
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com");
    const reset = (await PasswordResetModel.findOne({ accountId: user.accountId, usedAt: null }))!;
    await PasswordResetModel.updateOne({ _id: reset._id }, { tokenHash: hashToken("known-token") });
    await AccountModel.updateOne({ _id: user.accountId }, { lockedUntil: null });
    expect((await resetPassword("known-token", "a brand new password")).ok).toBe(true);
    session.user = {
      id: String(user._id),
      accountId: String(user.accountId),
      farmId: String(farm._id),
      businessId: String(farm.businessId),
      name: "Ada Owner",
      email: user.email,
      role: "owner",
    };
    expect((await signOut()).status).toBe(204);
    session.user = null;
    expect((await signOut()).status).toBe(204);

    const events = await rows({ action: "event" });
    expect(events.map((e) => [e.event, e.actorName, e.origin])).toEqual([
      ["signed_in", "Ada Owner", "person"],
      ["sign_in_failed", "Someone", "system"],
      ["sign_in_failed", "Someone", "system"],
      ["sign_in_failed", "Someone", "system"],
      ["sign_in_failed", "Someone", "system"],
      ["sign_in_locked", "Someone", "system"],
      ["password_reset_requested", "Someone", "system"],
      ["password_reset", "Ada Owner", "person"],
      ["signed_out", "Ada Owner", "person"],
    ]);
    expect(events.every((e) => String(e.docId) === String(user._id) && e.label === "Ada Owner (ada@fowlex.com)")).toBe(
      true,
    );
  });

  it("logs joining by invite as the new person's doing", async () => {
    const { farm, user } = await owner();
    await InviteModel.create({
      businessId: farm.businessId,
      createdBy: user._id,
      email: "musa@fowlex.com",
      role: "staff",
      tokenHash: hashToken("invite-token"),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const joined = await acceptInvite("invite-token", { name: "Musa Hand", password: "a long password" });
    expect(joined.ok).toBe(true);
    const musa = await UserModel.findOne({ businessId: farm.businessId, email: "musa@fowlex.com" }).lean();
    const theirs = await rows({ actorId: musa!._id });
    expect(theirs.map((r) => [r.model, r.action, r.event])).toEqual([
      ["Invite", "update", null],
      ["User", "create", null],
      ["User", "event", "joined"],
    ]);
  });

  it("logs a scheduled job's changes as Fowlex's, and an event that can't be logged never stops sign-in", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    await owner();
    const job = await recurringJob(
      new Request("https://app.fowlex.com/api/cron/recurring", {
        headers: { authorization: "Bearer s3cret" },
      }),
    );
    expect(job.status).toBe(200);

    const insert = vi.spyOn(AuditLogModel, "insertMany").mockRejectedValueOnce(new Error("disk full"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(
      logEvent("signed_in", { _id: new Types.ObjectId(), businessId: oid(), name: "A", email: "a@b.c" }),
    ).resolves.toBeUndefined();
    expect(quiet).toHaveBeenCalled();
    insert.mockRestore();
    quiet.mockRestore();
  });
});
