import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as listCustomers, POST as addCustomer } from "./customers/route";
import { POST as chooseFarm } from "./farms/current/route";
import { POST as setBank } from "./wallet/bank/route";
import { POST as sendCode } from "./wallet/code/route";
import { POST as setPin } from "./wallet/pin/route";
import { PATCH as setSecurity } from "./wallet/security/route";
import { POST as topUp } from "./wallet/top-up/route";
import { POST as decide } from "./wallet/withdrawals/[id]/route";
import { POST as withdraw } from "./wallet/withdrawals/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import type { SubscriptionStatus } from "@/lib/billing/status";
import { createPlan } from "@/lib/plans/service";
import { CustomerModel } from "@/models/customer";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors, seatMember } from "@/test/actors";
import { outbox } from "@/lib/email";
import { clearBankCache } from "@/lib/paystack/banks";
import { WalletSecurityModel } from "@/models/wallet-security";

const PASSWORD = "a long farm password";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const at = (path: string, method: string, body?: unknown) =>
  new Request(`https://app.fowlex.com${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

let ada: CurrentUser;
beforeEach(async () => {
  ada = actor({ email: "ada@f.com" });
  session.user = ada;
  await seatActors();
});

async function subscription(status: SubscriptionStatus, fields: Record<string, unknown> = {}) {
  const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
  await SubscriptionModel.create({ businessId: ada.businessId, planId: plan.id, status, ...fields });
}

describe("a read-only business", () => {
  it("can't change anything: every write answers 403 read_only, with the way to billing", async () => {
    await subscription("read_only");
    const res = await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }));
    expect(res.status).toBe(403);
    const { error } = await res.json();
    expect(error.code).toBe("read_only");
    expect(error.message).toMatch(/read-only .* until the subscription is paid/);
    expect(error.details).toEqual({ billing: "/settings/billing" });
    expect(await CustomerModel.countDocuments({ businessId: ada.businessId })).toBe(0);
  });

  it("still reads everything, and still moves between its farms", async () => {
    await subscription("read_only");
    expect((await listCustomers(new Request("https://app.fowlex.com/api/customers"))).status).toBe(200);
    const moved = await chooseFarm(at("/api/farms/current", "POST", { farm: ada.farmId }));
    expect(moved.status).toBe(200);
  });

  it("is a cancelled one whose paid period is over; until then it works", async () => {
    await subscription("cancelled", { currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }))).status).toBe(
      201,
    );
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { currentPeriodEnd: new Date(Date.now() - 1) });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Baba Tunde", type: "individual" }))).status).toBe(
      403,
    );
  });

  it("reads only the moment a trial with no card ends, before the daily job comes round", async () => {
    await subscription("trialing", { trialEndsAt: new Date(Date.now() - 60_000) });
    const res = await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("read_only");
    // With a card on file the job charges it: until then, it carries on.
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { authorizationCode: "AUTH_x" });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Baba Tunde", type: "individual" }))).status).toBe(
      201,
    );
  });

  it("reads only the moment its grace days are over", async () => {
    await subscription("grace", { graceEndsAt: new Date(Date.now() - 60_000), pastDueSince: new Date() });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }))).status).toBe(
      403,
    );
  });

  it("works as before when it's paid up, on trial or has no subscription yet", async () => {
    expect((await addCustomer(at("/api/customers", "POST", { name: "One", type: "individual" }))).status).toBe(201);
    await subscription("trialing");
    expect((await addCustomer(at("/api/customers", "POST", { name: "Two", type: "individual" }))).status).toBe(201);
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { status: "past_due" });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Three", type: "individual" }))).status).toBe(201);
  });
});

describe("a read-only business's own money", () => {
  const codeOf = async (res: Response) => (await res.json().catch(() => ({})))?.error?.code ?? null;
  const someId = "6650a00000000000000000ff";

  it("can still be withdrawn: asking, an owner's say, the code and the PIN", async () => {
    await subscription("read_only");
    const asked = await withdraw(at("/api/wallet/withdrawals", "POST", { amountKobo: 100_000 }));
    expect(await codeOf(asked)).not.toBe("read_only");
    const decided = await decide(at(`/api/wallet/withdrawals/${someId}`, "POST", { decision: "decline" }), {
      params: Promise.resolve({ id: someId }),
    });
    expect(await codeOf(decided)).not.toBe("read_only");
    const code = await sendCode(at("/api/wallet/code", "POST", { purpose: "withdraw" }));
    expect(await codeOf(code)).not.toBe("read_only");
    const pin = await setPin(at("/api/wallet/pin", "POST", { pin: "482915" }));
    expect(await codeOf(pin)).not.toBe("read_only");
  });

  it("can't be topped up, nor its withdrawal settings changed", async () => {
    await subscription("read_only");
    for (const res of [
      await topUp(at("/api/wallet/top-up", "POST", { amountKobo: 100_000, method: "card" })),
      await setSecurity(at("/api/wallet/security", "PATCH", { financeMayWithdraw: true })),
    ]) {
      expect(res.status).toBe(403);
      expect(await codeOf(res)).toBe("read_only");
    }
  });

  it("adds its first bank account (password, code, every owner told, 48 hours' wait), but can't change it", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    vi.stubEnv("PAYSTACK_SIMULATE", "1");
    clearBankCache();
    outbox().length = 0;
    await seatMember(ada, { password: PASSWORD });
    await subscription("read_only");
    const ask = async (accountNumber: string) => {
      await sendCode(at("/api/wallet/code", "POST", { purpose: "bank" }));
      const code = /\b(\d{6})\b/.exec(
        outbox()
          .filter((m) => m.to === ada.email)
          .at(-1)?.subject ?? "",
      )?.[1];
      return setBank(at("/api/wallet/bank", "POST", { bankCode: "058", accountNumber, password: PASSWORD, code }));
    };
    // Without the password and a code, it's still refused as ever (not for reading only).
    expect(await codeOf(await setBank(at("/api/wallet/bank", "POST", { bankCode: "058" })))).not.toBe("read_only");

    const first = await ask("0123456781");
    expect(first.status).toBe(200);
    const security = await WalletSecurityModel.findOne({ businessId: ada.businessId }).lean();
    expect(security!.bank).toMatchObject({ bankCode: "058", accountNumber: "0123456781" });
    expect(security!.bankChangedAt).not.toBeNull();
    expect(outbox().some((m) => m.to === ada.email && /bank account for withdrawals/i.test(m.subject))).toBe(true);

    // Changing it waits until the subscription is paid.
    const change = await ask("0123456782");
    expect(change.status).toBe(403);
    expect(await codeOf(change)).toBe("read_only");
    expect((await WalletSecurityModel.findOne({ businessId: ada.businessId }).lean())!.bank).toMatchObject({
      accountNumber: "0123456781",
    });
    vi.unstubAllEnvs();
  });
});
