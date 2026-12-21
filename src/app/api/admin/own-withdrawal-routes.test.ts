import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as open } from "./treasury/open/route";
import { POST as setBank } from "./treasury/own/bank/route";
import { POST as setPin } from "./treasury/own/pin/route";
import { GET as view, POST as withdraw } from "./treasury/own/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { clearBankCache } from "@/lib/paystack/banks";
import { resetSimulator } from "@/lib/paystack/simulator";
import { TreasuryModel } from "@/models/treasury";
import { ADMIN_PASSWORD, codeAt, makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator({ balance: 10_000_000 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const post = (body: unknown) =>
  new Request("https://admin.fowlex.com/api/x", { method: "POST", body: JSON.stringify(body) });
let staff = 0;
async function signInAs(role: AdminRole) {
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
/** A fresh authenticator code: the clock moves half a minute so the code is new. */
function freshCode() {
  vi.setSystemTime(new Date(Date.now() + 31_000));
  return codeAt(Date.now());
}

describe("Fowlex's own withdrawal, from the console", () => {
  it("treasury sets its PIN and the company account, then withdraws Fowlex's own money; others can't", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await signInAs("super_admin");
    expect((await open(post({ reason: "Opening the wallets at go-live" }))).status).toBe(201);
    await signInAs("billing");
    expect((await withdraw(post({}))).status).toBe(403);
    await signInAs("treasury");
    expect((await setPin(post({ pin: "482915", password: ADMIN_PASSWORD, code: freshCode() }))).status).toBe(200);
    const bank = await setBank(
      post({ bankCode: "058", accountNumber: "0123456785", code: freshCode(), reason: "Fowlex's GTBank account" }),
    );
    expect(await bank.json()).toMatchObject({ bankName: "Guaranty Trust Bank" });
    await TreasuryModel.updateMany({}, { $set: { companyBankChangedAt: new Date(Date.now() - 49 * 3_600_000) } });
    const shown = await (await view(new Request("https://admin.fowlex.com/api/treasury/own"))).json();
    expect(shown).toMatchObject({ oursKobo: 10_000_000, pinSet: true, can: true });
    expect(shown.withdrawals).toMatchObject({ rows: [], total: 0, page: 1, size: 5 });
    expect((await view(new Request("https://admin.fowlex.com/api/treasury/own?size=201"))).status).toBe(400);
    const sent = await withdraw(
      post({
        amountKobo: 1_000_000,
        pin: "482915",
        code: freshCode(),
        key: randomUUID(),
        reason: "Fowlex's November earnings",
      }),
    );
    expect(sent.status).toBe(201);
    expect(await sent.json()).toMatchObject({ status: "success", amountKobo: 1_000_000 });
  });
});
