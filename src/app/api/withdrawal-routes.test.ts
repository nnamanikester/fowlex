import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as freeze } from "./admin/withdrawals/freeze/route";
import { POST as review } from "./admin/withdrawals/[id]/route";
import { GET as queue } from "./admin/withdrawals/route";
import { PATCH as rules } from "./admin/withdrawals/rules/route";
import { POST as setBank } from "./wallet/bank/route";
import { POST as sendCode } from "./wallet/code/route";
import { POST as setPin } from "./wallet/pin/route";
import { PATCH as security } from "./wallet/security/route";
import { POST as decide } from "./wallet/withdrawals/[id]/route";
import { GET as preview } from "./wallet/withdrawals/preview/route";
import { GET as panel, POST as withdraw } from "./wallet/withdrawals/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { clearBankCache } from "@/lib/paystack/banks";
import { resetSimulator } from "@/lib/paystack/simulator";
import { WalletSecurityModel } from "@/models/wallet-security";
import { VerificationCodeModel } from "@/models/verification-code";
import { actor, seatActors, seatMember } from "@/test/actors";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";
import { fundWallet } from "@/test/money";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  session.user = null;
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator();
  outbox().length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const N = (naira: number) => naira * 100;
const PASSWORD = "a long farm password";
const APP = "https://app.fowlex.com";
const send = (method: string, body?: unknown, path = "/api/x") =>
  new Request(`${APP}${path}`, {
    method,
    headers: { "user-agent": "Phone A" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

/** Codes are a minute apart at least: the test moves the codes it made back in time instead of waiting. */
async function codeFor(purpose: string) {
  await VerificationCodeModel.collection.updateMany(
    {},
    { $set: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } },
  );
  expect((await sendCode(send("POST", { purpose }))).status).toBe(200);
  return /\b(\d{6})\b/.exec(outbox().at(-1)!.subject)![1];
}

let staff = 0;
async function signInAdmin(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}${++staff}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

describe("the wallet's withdraw API", () => {
  it("an owner sets a PIN and the bank, waits, withdraws, and a second owner approves above the limit", async () => {
    const owner = actor({ email: "ada@farm.ng", name: "Ada" });
    const second = actor({ farmId: owner.farmId, email: "bola@farm.ng", name: "Bola" });
    const staffer = actor({ farmId: owner.farmId, role: "staff", email: "s@farm.ng", name: "Sam" });
    await seatActors();
    for (const who of [owner, second]) await seatMember(who, { password: PASSWORD });
    await fundWallet(owner.businessId, N(500_000));

    expect((await panel(send("GET"))).status).toBe(401);
    session.user = staffer;
    expect((await withdraw(send("POST", {}))).status).toBe(403);
    session.user = owner;

    expect((await setPin(send("POST", { pin: "482915", password: PASSWORD, code: await codeFor("pin") }))).status).toBe(
      200,
    );
    const bank = await setBank(
      send("POST", { bankCode: "058", accountNumber: "0123456781", password: PASSWORD, code: await codeFor("bank") }),
    );
    expect(await bank.json()).toMatchObject({ account: "Guaranty Trust Bank ••••6781 (CHIOMA EZE)" });
    const shown = await (await panel(send("GET"))).json();
    expect(shown).toMatchObject({
      pin: { set: true },
      bank: { accountNumber: "••••6781" },
      can: { withdraw: true, manage: true },
    });
    expect(shown.bankReadyAt).not.toBeNull();
    // The 48 hours, gone by.
    await WalletSecurityModel.updateOne(
      { businessId: owner.businessId },
      { $set: { bankChangedAt: new Date(Date.now() - 49 * 3_600_000) } },
    );
    expect(await (await preview(send("GET", undefined, "/api/x?amountKobo=1000000"))).json()).toMatchObject({
      enough: true,
    });

    const key = randomUUID();
    const first = await withdraw(
      send("POST", { amountKobo: N(10_000), pin: "482915", code: await codeFor("withdraw"), key }),
    );
    expect(first.status).toBe(201);
    const made = await first.json();
    expect(made.status).toBe("review");

    // Fowlex approves it in the console.
    await signInAdmin("read_only");
    expect((await review(send("POST", { approve: true, reason: "Checked with the owner" }), ctx(made.id))).status).toBe(
      403,
    );
    await signInAdmin("treasury");
    expect(
      (await (await queue(new Request("https://admin.fowlex.com/api/withdrawals"))).json()).review.rows,
    ).toHaveLength(1);
    const reviewed = await review(send("POST", { approve: true, reason: "Checked with the owner" }), ctx(made.id));
    expect((await reviewed.json()).status).toBe("success");

    // Above the two-person amount: Bola approves.
    expect(
      (
        await security(
          send("PATCH", {
            financeMayWithdraw: false,
            approvalAboveKobo: N(20_000),
            password: PASSWORD,
            code: await codeFor("settings"),
          }),
        )
      ).status,
    ).toBe(200);
    const big = await (
      await withdraw(
        send("POST", { amountKobo: N(30_000), pin: "482915", code: await codeFor("withdraw"), key: randomUUID() }),
      )
    ).json();
    expect(big.status).toBe("approval");
    session.user = second;
    expect((await decide(send("POST", { decision: "maybe" }), ctx(big.id))).status).toBe(400);
    await setPin(send("POST", { pin: "731942", password: PASSWORD, code: await codeFor("pin") }));
    const approved = await decide(
      send("POST", { decision: "approve", pin: "731942", code: await codeFor("approve") }),
      ctx(big.id),
    );
    expect((await approved.json()).status).toBe("success");
    const other = await (
      await withdraw(
        send("POST", { amountKobo: N(30_000), pin: "731942", code: await codeFor("withdraw"), key: randomUUID() }),
      )
    ).json();
    session.user = owner;
    // Waiting for Ada to approve, whatever page of the list is open.
    const asked = await (await panel(send("GET", undefined, "/api/x?page=2&size=2"))).json();
    expect(asked.waiting.map((w: { id: string }) => w.id)).toEqual([other.id]);
    expect(asked.withdrawals).toMatchObject({ total: 3, page: 2, size: 2 });
    expect(asked.withdrawals.rows.map((w: { id: string }) => w.id)).toEqual([made.id]);
    const bad = await panel(send("GET", undefined, "/api/x?size=201"));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.field).toBe("size");
    expect((await (await decide(send("POST", { decision: "decline" }), ctx(other.id))).json()).status).toBe("rejected");
  });
});

describe("the console's withdrawals API", () => {
  it("freezes and unfreezes with a reason, and changes the rules; read-only staff only look", async () => {
    const owner = actor({ email: "ada@farm.ng" });
    await seatActors();
    await signInAdmin("read_only");
    expect((await queue(new Request("https://admin.fowlex.com/api/withdrawals"))).status).toBe(200);
    expect((await freeze(send("POST", { frozen: true, reason: "Incident at Paystack" }))).status).toBe(403);
    await signInAdmin("treasury");
    const frozen = await freeze(
      send("POST", { businessId: owner.businessId, frozen: true, reason: "Owner reported fraud" }),
    );
    expect(await frozen.json()).toEqual({ businessId: owner.businessId, frozen: true });
    const listed = await (
      await queue(new Request("https://admin.fowlex.com/api/withdrawals?frozenSize=1&recentPage=2"))
    ).json();
    expect(listed.frozenBusinesses).toMatchObject({ total: 1, size: 1 });
    expect(listed.frozenBusinesses.rows).toHaveLength(1);
    expect(listed.recent).toMatchObject({ page: 2, size: 50 });
    expect((await queue(new Request("https://admin.fowlex.com/api/withdrawals?reviewPage=0"))).status).toBe(400);
    const changed = await rules(
      send("PATCH", {
        countryCode: "NG",
        currency: "NGN",
        minMinor: N(1_000),
        maxPerWithdrawalMinor: N(100_000),
        maxPerDayMinor: N(200_000),
        reviewAboveMinor: N(50_000),
        maxPerHour: 2,
        reason: "Lower while we start",
      }),
    );
    expect((await changed.json()).maxPerHour).toBe(2);
    expect((await rules(send("PATCH", { reason: "" }))).status).toBe(400);
  });
});
