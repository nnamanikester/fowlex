import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as fund } from "./businesses/[id]/wallet/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { credit } from "@/lib/wallets/ledger";
import { businessWallet, platformWallet } from "@/lib/wallets/service";
import { actor, seatActors } from "@/test/actors";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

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

const ask = (businessId: string, body: Record<string, unknown>) =>
  fund(new Request("https://admin.fowlex.com/api/x", { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: businessId }),
  });

describe("POST /api/businesses/:id/wallet", () => {
  it("treasury funds a business's wallet from Fowlex's own; support is refused", async () => {
    const ada = actor();
    await seatActors();
    await credit(
      await platformWallet({ countryCode: "NG", currency: "NGN" }),
      { currency: "NGN", amount: 10_000_000, category: "adjustment" },
      { reference: "ours" },
    );
    const body = {
      key: randomUUID(),
      amountKobo: 5_000_000,
      reason: "Making up for the outage",
      confirm: "Fowlex Farms",
    };

    await signInAs("support");
    const refused = await ask(ada.businessId, body);
    expect(refused.status).toBe(403);
    expect((await businessWallet(ada.businessId)).balance).toBe(0);

    await signInAs("treasury");
    const res = await ask(ada.businessId, body);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ amountKobo: 5_000_000, balanceAfter: 5_000_000, again: false });
    expect((await (await ask(ada.businessId, body)).json()).again).toBe(true);
    expect((await businessWallet(ada.businessId)).balance).toBe(5_000_000);

    const tooMuch = await ask(ada.businessId, { ...body, key: randomUUID(), amountKobo: 5_000_001 });
    expect(tooMuch.status).toBe(409);
    expect((await tooMuch.json()).error).toMatchObject({ code: "above_ours", field: "amountKobo" });
  });
});
