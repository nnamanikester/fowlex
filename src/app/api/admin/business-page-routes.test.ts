import mongoose, { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as endDeal, POST as agree } from "./businesses/[id]/deal/route";
import { POST as note } from "./businesses/[id]/notes/route";
import { POST as refund } from "./businesses/[id]/payments/[paymentId]/refund/route";
import { GET as profile } from "./businesses/[id]/profile/route";
import { POST as manage } from "./businesses/[id]/subscription/route";
import { GET as timeline } from "./businesses/[id]/timeline/route";
import { consoleTitle, type TimelineEntry } from "@/lib/admin/business-profile";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { credit } from "@/lib/wallets/ledger";
import { businessWallet } from "@/lib/wallets/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { HouseModel } from "@/models/house";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";
import { SupportRequestModel } from "@/models/support-request";
import { WalletSecurityModel } from "@/models/wallet-security";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(async () => {
  jar.clear();
  await plansMigration.up({ dryRun: false, log: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const DAY = 86_400_000;
const REASON = "Asked by the owner on a call";
const req = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}-${new Types.ObjectId()}@fowlex.com`, name: "Ada Obi" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** Harbour Birds on Starter, active, paid, with a saved card. */
async function harbour() {
  const a = actor({ email: `${new Types.ObjectId()}@f.com` });
  await seatActors();
  const starter = (await currentPlan("starter"))!;
  await BusinessModel.updateOne({ _id: a.businessId }, { name: "Harbour Birds", planId: starter.id });
  const end = new Date(Date.now() + 10 * DAY);
  await SubscriptionModel.create({
    businessId: a.businessId,
    planId: starter.id,
    status: "active",
    interval: "monthly",
    farmsPaidFor: 1,
    currentPeriodStart: new Date(end.getTime() - 30 * DAY),
    currentPeriodEnd: end,
    nextChargeAt: end,
    authorizationCode: "AUTH_abc123",
    card: { last4: "4081", brand: "visa", email: a.email },
  });
  const payment = await BillingPaymentModel.create({
    businessId: a.businessId,
    reference: "bill_harbour",
    kind: "subscription",
    status: "success",
    amountKobo: 2_687_500,
    paidAt: new Date(Date.now() - 20 * DAY),
  });
  return { id: a.businessId, payment: String(payment._id), a };
}

const eventsOf = async (id: string) =>
  ((await (await timeline(req("GET"), ctx(id))).json()) as { rows: TimelineEntry[] }).rows;
const pageOf = async (id: string, query: string) =>
  (await (await timeline(new Request(`https://admin.fowlex.com/x?${query}`), ctx(id))).json()) as {
    rows: TimelineEntry[];
    total: number;
    page: number;
    size: number;
  };

describe("a business's page in the console (plan step 7.3)", () => {
  it("does every 4.12 action, and each shows in the business's timeline with who and why", async () => {
    const paystack = mockPaystack();
    const { id, payment } = await harbour();
    await signInAs("super_admin");
    const act = async (body: Record<string, unknown>) =>
      expect((await manage(req("POST", { reason: REASON, ...body }), ctx(id))).status).toBe(200);

    await act({ action: "plan", plan: "growth", interval: "yearly", farms: 2 });
    await act({ action: "dates", nextChargeAt: new Date(Date.now() + 40 * DAY).toISOString() });
    await act({ action: "free_months", months: 1 });
    await act({ action: "pause" });
    await act({ action: "resume" });
    await act({ action: "cancel", when: "period_end" });
    expect(
      (
        await refund(req("POST", { key: "k-000001", amountKobo: 500_000, reason: "Charged twice by mistake" }), {
          params: Promise.resolve({ id, paymentId: payment }),
        })
      ).status,
    ).toBe(200);
    expect(paystack.some((c) => c.url.endsWith("/refund"))).toBe(true);
    expect(
      (await agree(req("POST", { kind: "percent", value: 20, applies: "both", reason: "Agreed at the expo" }), ctx(id)))
        .status,
    ).toBe(201);
    expect((await endDeal(req("DELETE", { reason: "The expo offer is over now" }), ctx(id))).status).toBe(204);
    expect((await note(req("POST", { text: "Owner prefers WhatsApp" }), ctx(id))).status).toBe(201);

    const events = await eventsOf(id);
    const console = events.filter((e) => e.kind === "console");
    expect(console.map((e) => e.title).reverse()).toEqual([
      "Plan, interval or farms changed",
      "Trial end or next charge moved",
      "Free months given",
      "Renewals paused",
      "Renewals resumed",
      "Subscription cancelled",
      "Payment refunded",
      "Deal agreed",
      "Deal ended",
      "Private note added",
    ]);
    expect(console.every((e) => e.actor === "Ada Obi (Fowlex)")).toBe(true);
    expect(console.find((e) => e.title === "Payment refunded")).toMatchObject({
      detail: "Charged twice by mistake",
      tone: "warning",
    });
    // The payment itself, and the sign-up, are on it too; newest first.
    expect(events.some((e) => e.kind === "payment" && e.title === "Paid ₦26,875.00")).toBe(true);
    // A business made before sign-ups were dated has no "Signed up".
    expect(events.some((e) => e.kind === "business")).toBe(false);
    const times = events.map((e) => Date.parse(e.at));
    expect([...times].sort((x, y) => y - x)).toEqual(times);
  });

  it("shows farms and houses, people and roles, usage against limits, wallet, freeze, support, notes and invoices", async () => {
    const { id } = await harbour();
    const farm = await FarmModel.create({ businessId: id, name: "North Farm" });
    await HouseModel.create([
      { businessId: id, farmId: farm._id, name: "House 1", nameKey: "house 1", capacity: 10_000 },
      { businessId: id, farmId: farm._id, name: "House 2", nameKey: "house 2", capacity: 10_000 },
    ]);
    await WalletSecurityModel.create({
      businessId: id,
      bank: {
        bankCode: "058",
        bankName: "GTBank",
        accountNumber: "0123454081",
        accountName: "Harbour Birds Ltd",
        recipientCode: "RCP_x",
        verifiedAt: new Date(),
      },
      frozen: { at: new Date(), byName: "Bola", reason: "Checking a disputed payment" },
    });
    await SupportRequestModel.collection.insertOne({
      businessId: new Types.ObjectId(id),
      number: "S-0001",
      accountId: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      name: "Chika Eze",
      topic: "money",
      status: "open",
      messages: [],
      lastMessageAt: new Date(),
      createdAt: new Date(),
      deletedAt: null,
    });
    await BillingInvoiceModel.collection.insertOne({
      businessId: new Types.ObjectId(id),
      number: "FWX-2026-000001",
      totalKobo: 2_687_500,
      issuedAt: new Date(),
      planName: "Starter",
      createdAt: new Date(),
      deletedAt: null,
    });
    await mongoose.connection.collection("users").insertMany([
      {
        businessId: new Types.ObjectId(id),
        accountId: new Types.ObjectId(),
        name: "Chika Eze",
        email: "chika@harbour.ng",
        role: "owner",
        status: "active",
        createdAt: new Date(),
        deletedAt: null,
      },
      // A customer is not one of its people.
      {
        businessId: new Types.ObjectId(id),
        accountId: new Types.ObjectId(),
        name: "Grill Lounge",
        email: "buy@grill.ng",
        role: "customer",
        status: "active",
        createdAt: new Date(),
        deletedAt: null,
      },
    ]);
    await credit(
      await businessWallet(id),
      { currency: "NGN", amount: 10_000_000, charge: 200_000, category: "payment" },
      { reference: "pay_1" },
    );
    await signInAs("support");
    expect((await note(req("POST", { text: "Called about the freeze" }), ctx(id))).status).toBe(201);
    expect((await note(req("POST", { text: 42 }), ctx(id))).status).toBe(400);
    expect((await note(req("POST", { text: "   " }), ctx(id))).status).toBe(400);
    expect((await note(req("POST", { text: "x".repeat(2001) }), ctx(id))).status).toBe(400);

    await BusinessModel.collection.updateOne(
      { _id: new Types.ObjectId(id) },
      { $set: { createdAt: new Date("2026-01-05T09:00:00Z") } },
    );
    const data = await (await profile(req("GET"), ctx(id))).json();
    expect(data.business).toMatchObject({ id, name: "Harbour Birds", status: "active" });
    expect(data.farms.find((f: { name: string }) => f.name === "North Farm")).toMatchObject({
      houses: 2,
      status: "active",
    });
    expect(data.people.map((p: { email: string; role: string }) => [p.email, p.role])).toEqual([
      ["chika@harbour.ng", "owner"],
    ]);
    expect(data.usage.map((u: { key: string }) => u.key)).toEqual(["farms", "team", "houses", "active_batches"]);
    expect(data.usage.find((u: { key: string }) => u.key === "houses")).toMatchObject({ used: 2 });
    expect(data.plan).toEqual({ name: "Starter", version: 1 });
    expect(data.wallet).toMatchObject({ balance: 9_800_000, available: 9_800_000 });
    expect(data.wallet.lines).toEqual([
      expect.objectContaining({
        direction: "credit",
        amount: 10_000_000,
        charge: 200_000,
        category: "payment",
        reference: "pay_1",
      }),
    ]);
    expect(data.withdrawals.bank).toBe("GTBank ••••••4081");
    expect(data.withdrawals.frozen).toMatchObject({ byName: "Bola", reason: "Checking a disputed payment" });
    expect(data.support).toEqual([
      expect.objectContaining({ number: "S-0001", topic: "Money, payments or the wallet", from: "Chika Eze" }),
    ]);
    expect(data.notes).toEqual([expect.objectContaining({ text: "Called about the freeze", byName: "Ada Obi" })]);
    expect(data.invoices).toEqual([expect.objectContaining({ number: "FWX-2026-000001", totalKobo: 2_687_500 })]);

    const events = await eventsOf(id);
    expect(events.find((e) => e.kind === "support")).toMatchObject({
      title: "Wrote to Fowlex (S-0001)",
      actor: "Chika Eze",
    });
    expect(events.find((e) => e.kind === "invoice")).toMatchObject({ title: "Invoice FWX-2026-000001 issued" });
    expect(events.at(-1)).toMatchObject({ kind: "business", title: "Signed up", at: "2026-01-05T09:00:00.000Z" });
  });

  it("shows a business on no plan at all as unlimited", async () => {
    const { id } = await harbour();
    await PlanModel.deleteMany({});
    await signInAs("read_only");
    const data = await (await profile(req("GET"), ctx(id))).json();
    expect(data.plan).toBeNull();
    expect(data.usage.every((u: { limit: number | null }) => u.limit === null)).toBe(true);
    expect(data.withdrawals).toEqual({ frozen: null, financeMayWithdraw: false, approvalAboveKobo: null, bank: null });
  });

  it("names failed and refunded charges plainly", async () => {
    const { id } = await harbour();
    await BillingPaymentModel.create([
      {
        businessId: id,
        reference: "f1",
        kind: "subscription",
        status: "failed",
        amountKobo: 2_687_500,
        failure: "Insufficient funds",
      },
      {
        businessId: id,
        reference: "r1",
        kind: "subscription",
        status: "refunded",
        amountKobo: 1_000_000,
        paidAt: new Date(),
      },
      { businessId: id, reference: "p1", kind: "subscription", status: "pending", amountKobo: 1_000_000 },
    ]);
    await signInAs("read_only");
    const titles = (await eventsOf(id)).filter((e) => e.kind === "payment").map((e) => [e.title, e.tone]);
    expect(titles).toContainEqual(["Charge of ₦26,875.00 failed", "danger"]);
    expect(titles).toContainEqual(["Payment of ₦10,000.00, refunded", "warning"]);
    expect(titles).toHaveLength(3);
  });

  it("is for staff who read businesses; notes for those who may write them; a 404 for no such business", async () => {
    const { id } = await harbour();
    await signInAs("read_only");
    expect((await profile(req("GET"), ctx(id))).status).toBe(200);
    expect((await note(req("POST", { text: "Hello" }), ctx(id))).status).toBe(403);
    await signInAs("sales");
    expect((await profile(req("GET"), ctx(String(new Types.ObjectId())))).status).toBe(404);
    expect((await timeline(req("GET"), ctx("not-an-id"))).status).toBe(404);
    expect((await note(req("POST", { text: "Hello" }), ctx(String(new Types.ObjectId())))).status).toBe(404);
  });
});

describe("a business's timeline, paged", () => {
  /** `n` of each source a minute apart, in turn: a note, a payment, an invoice, a message. */
  async function events(businessId: string, n: number) {
    const base = Date.now() - 4 * n * 60_000;
    const at = (i: number) => new Date(base + i * 60_000);
    const id = new Types.ObjectId(businessId);
    await AdminAuditModel.collection.insertMany(
      Array.from({ length: n }, (_, i) => ({
        adminId: null,
        adminName: "Sade",
        action: "notes.write",
        kind: null,
        target: { businessId: id, type: "business", id: businessId },
        reason: `Note ${i}`,
        at: at(4 * i),
      })),
    );
    await BillingPaymentModel.collection.insertMany(
      Array.from({ length: n }, (_, i) => ({
        businessId: id,
        reference: `bill_${i}`,
        kind: "subscription",
        status: "success",
        amountKobo: 100_000,
        paidAt: null,
        createdAt: at(4 * i + 1),
        updatedAt: at(4 * i + 1),
      })),
    );
    await BillingInvoiceModel.collection.insertMany(
      Array.from({ length: n }, (_, i) => ({
        businessId: id,
        number: `FWX-2026-${String(i).padStart(6, "0")}`,
        paymentId: new Types.ObjectId(),
        reference: `bill_${i}`,
        totalKobo: 100_000,
        issuedAt: at(4 * i + 2),
      })),
    );
    await SupportRequestModel.collection.insertMany(
      Array.from({ length: n }, (_, i) => ({
        businessId: id,
        number: `SUP-${i}`,
        accountId: new Types.ObjectId(),
        userId: new Types.ObjectId(),
        name: "Ada",
        topic: "billing",
        createdAt: at(4 * i + 3),
        updatedAt: at(4 * i + 3),
      })),
    );
    await Promise.all(
      [AdminAuditModel, BillingPaymentModel, BillingInvoiceModel, SupportRequestModel].map((m) => m.syncIndexes()),
    );
  }

  it("merges the four sources newest first, a page at a time, with the total", async () => {
    const { id } = await harbour();
    await BillingPaymentModel.deleteMany({ businessId: id });
    await events(id, 3);
    await signInAs("read_only");
    const first = await pageOf(id, "size=5");
    // Three of each (a business from before sign-up says nothing of when it started).
    expect(first).toMatchObject({ total: 12, page: 1, size: 5 });
    expect(first.rows.map((e) => e.kind)).toEqual(["support", "invoice", "payment", "console", "support"]);
    const third = await pageOf(id, "size=5&page=3");
    expect(third.rows.map((e) => [e.kind, e.detail])).toEqual([
      ["payment", "bill_0"],
      ["console", "Note 0"],
    ]);
    const all = await pageOf(id, "size=50");
    expect(all.rows.map((e) => e.at)).toEqual([...all.rows.map((e) => e.at)].sort().reverse());
    expect((await timeline(new Request("https://admin.fowlex.com/x?size=500"), ctx(id))).status).toBe(400);
  });

  it("opens the first page of 10,000 events in under a second", async () => {
    const { id } = await harbour();
    await BillingPaymentModel.deleteMany({ businessId: id });
    await events(id, 2_500);
    await signInAs("read_only");
    const started = performance.now();
    const page = await pageOf(id, "");
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});

describe("what a console change reads as", () => {
  it("names each kind in plain words", () => {
    expect(consoleTitle("subscription.change", "nope")).toBe("Subscription changed");
    expect(consoleTitle("subscription.change", null)).toBe("Subscription changed");
    expect(consoleTitle("deal.create", "replace")).toBe("Deal replaced");
    expect(consoleTitle("deal.create", null)).toBe("Deal changed");
    expect(consoleTitle("features.override", null)).toBe("Feature or limit switched");
    expect(consoleTitle("business.suspend", "restore")).toBe("Business restored");
    expect(consoleTitle("business.suspend", "suspend")).toBe("Business suspended");
    expect(consoleTitle("data.delete", null)).toBe("Data deletion changed");
    expect(consoleTitle("withdrawals.freeze", null)).toBe("Withdrawals frozen or unfrozen");
    expect(consoleTitle("wallet.correct", null)).toBe("Wallet corrected");
    expect(consoleTitle("impersonate", null)).toBe("Fowlex looked as the business");
    expect(consoleTitle("something.new", null)).toBe("something.new");
  });
});
