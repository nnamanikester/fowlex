import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as bulk } from "./withdrawals/bulk/route";
import { GET as desk } from "./withdrawals/desk/route";
import { POST as check } from "./withdrawals/[id]/check/route";
import { POST as remind } from "./withdrawals/[id]/remind/route";
import { POST as retry } from "./withdrawals/[id]/retry/route";
import { GET as detail } from "./withdrawals/[id]/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { WithdrawalModel } from "@/models/withdrawal";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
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
});

const REASON = "Checked with the owner by phone";
const req = (method: string, body?: unknown, query = "") =>
  new Request(`https://admin.fowlex.com/api/withdrawals/x${query}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}-${new Types.ObjectId()}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** A withdrawal as it's stored, without the wallet behind it: enough for what the routes answer. */
async function withdrawal(businessId: string, status: string, n: number, reviewReasons: string[] = []) {
  const [w] = await WithdrawalModel.collection
    .insertMany([
      {
        businessId: new Types.ObjectId(businessId),
        key: `k${n}`,
        reference: `fwx-wd-test-${n}`,
        amountKobo: 1_000_000 * n,
        currency: "NGN",
        charges: { paystackFee: 2_500, fowlexCharge: 0, total: 1_000_000 * n + 2_500 },
        status,
        requestedBy: { id: null, name: "Ada" },
        bank: { recipientCode: "RCP_x", bankName: "GTBank", accountNumber: "0123456789", accountName: "ADA FARM" },
        approval: null,
        reviewReasons,
        decision: null,
        device: { fingerprint: "a", ip: "1.2.3.4", userAgent: "Phone" },
        failure: status === "failed" ? "Account name mismatch" : "",
        sentAt: status === "failed" ? new Date() : null,
        settledAt: status === "failed" ? new Date() : null,
        retryOf: null,
        retriedAs: null,
        createdAt: new Date(Date.now() - n * 3_600_000),
        deletedAt: null,
      },
    ])
    .then((r) => Object.values(r.insertedIds));
  return String(w);
}

describe("the Withdrawals desk API", () => {
  it("lets anyone who sees payments read it, and only reviewers act", async () => {
    const owner = actor({ name: "Ada" });
    await seatActors();
    const low = await withdrawal(owner.businessId, "review", 1, ["first"]);
    const failed = await withdrawal(owner.businessId, "failed", 2);
    await withdrawal(owner.businessId, "success", 3);

    await signInAs("read_only");
    const queue = await (await desk(req("GET"))).json();
    expect(queue).toMatchObject({ total: 1, counts: { review: 1, failed: 1, paid: 1, all: 3 }, page: 1, size: 25 });
    const paged = await (await desk(req("GET", undefined, "?view=all&size=5&page=2&q=x"))).json();
    expect(paged).toMatchObject({ page: 2, size: 5, rows: [] });
    expect((await detail(req("GET"), ctx(failed))).status).toBe(200);
    expect((await bulk(req("POST", { ids: [low], reason: REASON }))).status).toBe(403);
    expect((await retry(req("POST", { reason: REASON }), ctx(failed))).status).toBe(403);
    expect((await check(req("POST"), ctx(failed))).status).toBe(403);
    expect((await remind(req("POST", { reason: REASON }), ctx(failed))).status).toBe(403);

    await signInAs("treasury");
    const story = await (await detail(req("GET"), ctx(failed))).json();
    expect(story.events.map((e: { title: string }) => e.title)).toEqual([
      "Ada asked for ₦20,000",
      "Sent to Paystack",
      "The transfer failed",
    ]);
    expect((await (await check(req("POST"), ctx(failed))).json()).withdrawal.status).toBe("failed");
    // It failed because of the account itself: it isn't sent again; the owners are emailed instead.
    const refused = await retry(req("POST", { reason: REASON }), ctx(failed));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.code).toBe("fix_bank");
    expect((await remind(req("POST", { reason: REASON }), ctx(failed))).status).toBe(200);
    // Only what waits for review is approved together; the rest is skipped with why.
    const out = await (await bulk(req("POST", { ids: [failed], reason: REASON }))).json();
    expect(out).toMatchObject({ approved: 0, skipped: [{ id: failed, why: "It isn't waiting for review." }] });
    expect((await bulk(req("POST", { ids: [low], reason: "short" }))).status).toBe(400);
  });
});
