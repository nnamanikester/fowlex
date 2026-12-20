import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fundBusinessWallet, fundingReference, fundingRoom, MESSAGE_MAX } from "./funding";
import { credit, hold, replay } from "./ledger";
import { position } from "./platform";
import { businessWallet, platformWallet } from "./service";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import { outbox } from "@/lib/email";
import * as emails from "@/lib/emails/send";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { fundWallet } from "@/test/money";

setupTestDb();
afterEach(() => {
  vi.restoreAllMocks();
});
beforeEach(() => {
  outbox().length = 0;
});

const N = (naira: number) => naira * 100;
const NG = { countryCode: "NG", currency: "NGN" };
const REASON = "Making up for the outage on Monday";
const TOLA: AdminUser = { id: "6650a0000000000000000001", name: "Tola", email: "tola@fowlex.com", role: "treasury" };
const asAdmin = <T>(fn: () => Promise<T>, admin: AdminUser = TOLA) =>
  withAdminContext({ ip: null, userAgent: null }, () =>
    asPlatform(async () => {
      setAdmin(admin);
      return fn();
    }),
  );
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; message: string }) => ({ status: e.status, code: e.code, message: e.message }),
  );

/**
 * ₦400,000 in the platform wallet: ₦100,000 of it another business's, so ₦300,000 is Fowlex's own.
 * Ada's business ("Fowlex Farms", two owners) has an empty wallet.
 */
async function treasury() {
  const ada = actor({ email: "ada@farm.ng", name: "Ada" });
  const bola = actor({ farmId: ada.farmId, email: "bola@farm.ng", name: "Bola" });
  const other = actor({ email: "other@farm.ng" });
  await seatActors();
  await seatMember(ada);
  await seatMember(bola);
  await credit(
    await platformWallet(NG),
    { currency: "NGN", amount: N(300_000), category: "adjustment" },
    { reference: "ours" },
  );
  await fundWallet(other.businessId, N(100_000));
  return { ada };
}

const fund = (businessId: string, input: Record<string, unknown> = {}, admin?: AdminUser) =>
  asAdmin(
    () =>
      fundBusinessWallet(businessId, {
        key: randomUUID(),
        amountKobo: N(50_000),
        reason: REASON,
        confirm: "Fowlex Farms",
        ...input,
      }),
    admin,
  );

describe("funding a business's wallet from Fowlex's money", () => {
  it("credits ₦50,000: held rises and ours falls by it, and the platform wallet doesn't move", async () => {
    const { ada } = await treasury();
    const before = await position(NG);
    expect(before).toMatchObject({ platform: N(400_000), held: N(100_000), ours: N(300_000) });

    const funded = await fund(ada.businessId);
    expect(funded).toMatchObject({ amountKobo: N(50_000), currency: "NGN", balanceAfter: N(50_000), again: false });
    expect((await businessWallet(ada.businessId)).balance).toBe(N(50_000));
    const after = await position(NG);
    expect(after.platform).toBe(before.platform);
    expect(after.held - before.held).toBe(N(50_000));
    expect(before.ours - after.ours).toBe(N(50_000));

    // One line, on the business wallet only: funding, from Fowlex, who and why.
    const lines = await WalletTransactionModel.find({ reference: funded.reference }).setOptions(ALL_BUSINESSES).lean();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      ownerType: "business",
      direction: "credit",
      category: "funding",
      amount: N(50_000),
      charge: 0,
      status: "success",
      counterparty: { name: "Fowlex" },
      actor: { type: "platform_user", name: "Tola" },
      details: { reason: REASON, by: "Tola" },
    });
    expect(String(lines[0].businessId)).toBe(ada.businessId);

    // Audited in the console's log, with the reason.
    const audit = await AdminAuditModel.findOne({ action: "wallet.fund" }).lean();
    expect(audit).toMatchObject({ kind: "fund", reason: REASON, adminName: "Tola" });
    expect(String(audit!.target!.businessId)).toBe(ada.businessId);

    // The owners are emailed, from Fowlex, and the activity log says so.
    const mail = outbox().filter((m) => m.subject === "Fowlex added ₦50,000.00 to your wallet");
    expect(mail.map((m) => m.to).sort()).toEqual(["ada@farm.ng", "bola@farm.ng"]);
    expect(mail[0].text).toContain("withdraw it to your bank");
    const told = await AuditLogModel.findOne({ businessId: ada.businessId, event: "wallet_funded" }).lean();
    expect(told).toMatchObject({ actorName: "Fowlex", label: "₦50,000.00 added to the wallet", model: "Wallet" });

    // The ledger still adds up.
    expect((await replay()).every((r) => r.matches)).toBe(true);
  });

  it("funds once for one console key: a double click", async () => {
    const { ada } = await treasury();
    const key = randomUUID();
    const first = await fund(ada.businessId, { key });
    const again = await fund(ada.businessId, { key });
    expect(again).toMatchObject({ reference: first.reference, again: true });
    expect(first.reference).toBe(fundingReference(key));
    expect((await businessWallet(ada.businessId)).balance).toBe(N(50_000));
    expect(await AdminAuditModel.countDocuments({ action: "wallet.fund" })).toBe(1);
    // Both at once: still once.
    const both = randomUUID();
    const results = await Promise.all([fund(ada.businessId, { key: both }), fund(ada.businessId, { key: both })]);
    expect(results.filter((r) => !r.again)).toHaveLength(1);
    expect((await businessWallet(ada.businessId)).balance).toBe(N(100_000));
  });

  it("refuses more than Fowlex's own, and what's set aside on the platform wallet doesn't count", async () => {
    const { ada } = await treasury();
    expect(await refusal(fund(ada.businessId, { amountKobo: N(400_000) }))).toMatchObject({
      status: 409,
      code: "above_ours",
    });
    expect(await refusal(fund(ada.businessId, { amountKobo: N(300_000) + 1 }))).toMatchObject({ code: "above_ours" });
    // ₦100,000 on its way out of Fowlex's own (an own withdrawal): ₦200,000 can be given.
    await hold(
      await platformWallet(NG),
      { currency: "NGN", amount: N(100_000), category: "withdrawal" },
      { reference: "own-out" },
    );
    expect(await fundingRoom(NG)).toMatchObject({ ours: N(300_000), setAside: N(100_000), limit: N(200_000) });
    expect((await refusal(fund(ada.businessId, { amountKobo: N(200_001) })))?.message).toContain("₦200,000.00");
    expect((await fund(ada.businessId, { amountKobo: N(200_000) })).balanceAfter).toBe(N(200_000));
    expect(await refusal(fund(ada.businessId, { amountKobo: 1 }))).toMatchObject({ code: "above_ours" });
    expect((await refusal(fund(ada.businessId, { amountKobo: 1 })))?.message).toContain("nothing of its own");
    expect((await businessWallet(ada.businessId)).balance).toBe(N(200_000));
  });

  it("two at once never give more than Fowlex's own", async () => {
    const { ada } = await treasury();
    const results = await Promise.allSettled([
      fund(ada.businessId, { amountKobo: N(200_000) }),
      fund(ada.businessId, { amountKobo: N(200_000) }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: "above_ours" });
    expect((await businessWallet(ada.businessId)).balance).toBe(N(200_000));
    expect((await position(NG)).ours).toBe(N(100_000));
  });

  it("asks for the amount, a reason, the business's name typed and a key", async () => {
    const { ada } = await treasury();
    expect(await refusal(fund(ada.businessId, { key: "x" }))).toMatchObject({ status: 400, code: "invalid" });
    expect(await refusal(fund(ada.businessId, { amountKobo: 0 }))).toMatchObject({ code: "invalid_amount" });
    expect(await refusal(fund(ada.businessId, { amountKobo: 12.5 }))).toMatchObject({ code: "invalid_amount" });
    expect(await refusal(fund(ada.businessId, { reason: "because" }))).toMatchObject({ code: "reason_required" });
    expect(await refusal(fund(ada.businessId, { confirm: "Fowlex" }))).toMatchObject({ code: "confirm" });
    // Its name in any case, with spaces around, is fine.
    expect(await fund(ada.businessId, { confirm: "  fowlex farms " })).toMatchObject({ again: false });
    expect(await refusal(fund("6650a00000000000000000ff"))).toMatchObject({ status: 404 });
    await BusinessModel.updateOne({ _id: ada.businessId }, { status: "closed" }).setOptions(ALL_BUSINESSES);
    expect(await refusal(fund(ada.businessId))).toMatchObject({ status: 409, code: "business_closed" });
  });

  it("is for super admins and treasury: support can't, nor anyone signed out", async () => {
    const { ada } = await treasury();
    expect(await refusal(fund(ada.businessId, {}, { ...TOLA, role: "support" }))).toMatchObject({ status: 403 });
    expect(await refusal(fund(ada.businessId, {}, { ...TOLA, role: "billing" }))).toMatchObject({ status: 403 });
    expect(await refusal(asPlatform(() => fundBusinessWallet(ada.businessId, {})))).toMatchObject({ status: 401 });
    expect(await fund(ada.businessId, {}, { ...TOLA, role: "super_admin" })).toMatchObject({ again: false });
    expect((await businessWallet(ada.businessId)).balance).toBe(N(50_000));
  });

  it("tells the owners a message when one is given; the reason stays in the audit log", async () => {
    const { ada } = await treasury();
    const MESSAGE = "Sorry for Monday's outage: this one is on us.";
    await fund(ada.businessId, { message: `  ${MESSAGE} ` });
    const mail = outbox().filter((m) => m.to === "ada@farm.ng");
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain(MESSAGE);
    expect(mail[0].text).not.toContain(REASON);
    const told = await AuditLogModel.findOne({ businessId: ada.businessId, event: "wallet_funded" }).lean();
    expect(told!.label).toBe(`₦50,000.00 added to the wallet: ${MESSAGE}`);
    expect(told!.label).not.toContain(REASON);
    const audit = await AdminAuditModel.findOne({ action: "wallet.fund" }).lean();
    expect(audit!.reason).toBe(REASON);
    // A message too long for an email line is refused, and nothing is funded.
    expect(await refusal(fund(ada.businessId, { message: "x".repeat(MESSAGE_MAX + 1) }))).toMatchObject({
      status: 400,
      code: "invalid",
    });
    expect((await businessWallet(ada.businessId)).balance).toBe(N(50_000));
  });

  it("says nothing more than the amount without a message, and never the reason", async () => {
    const { ada } = await treasury();
    await fund(ada.businessId, { message: "   " });
    const mail = outbox().find((m) => m.to === "ada@farm.ng")!;
    expect(mail.text).not.toContain("From Fowlex");
    expect(mail.text).not.toContain(REASON);
  });

  it("still funds when the email or the activity line can't be written", async () => {
    const { ada } = await treasury();
    vi.spyOn(emails, "sendFowlexTemplate").mockRejectedValue(new Error("Resend is down"));
    vi.spyOn(AuditLogModel, "insertMany").mockRejectedValueOnce(new Error("Mongo hiccup"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await fund(ada.businessId)).balanceAfter).toBe(N(50_000));
    expect(console.error).toHaveBeenCalledTimes(3);
  });
});
