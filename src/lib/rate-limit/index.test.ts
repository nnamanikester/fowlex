import { describe, expect, it } from "vitest";

import { count1, ensureUnder, ipOf, limit, RateLimited, refusal429, type Rule, RULES, triesOf, waitWords } from ".";
import { RateLimitModel } from "@/models/rate-limit";
import { setupTestDb } from "@/test/db";

setupTestDb();

const RULE: Rule = { name: "test", limit: 3, window: 600, message: "That's a lot." };
const at = (iso: string) => new Date(iso);

describe("limit", () => {
  it("lets the limit through, refuses the next with how long to wait, and opens again with the next window", async () => {
    const now = at("2026-12-16T10:02:00Z");
    for (let i = 1; i <= 3; i++) expect(await limit(RULE, "1.2.3.4", now)).toBe(i);
    const refused = await limit(RULE, "1.2.3.4", now).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(RateLimited);
    // The window is 10:00 to 10:10: eight minutes left.
    expect(refused).toMatchObject({ status: 429, code: "rate_limited", retryAfter: 480 });
    expect((refused as RateLimited).message).toBe("That's a lot. Try again in 8 minutes.");
    expect((refused as RateLimited).headers).toEqual({ "Retry-After": "480" });

    expect(await limit(RULE, "1.2.3.4", at("2026-12-16T10:10:00Z"))).toBe(1);
  });

  it("counts each address, and each rule, apart", async () => {
    const now = at("2026-12-16T10:00:00Z");
    for (let i = 0; i < 3; i++) await limit(RULE, "1.1.1.1", now);
    expect(await limit(RULE, "2.2.2.2", now)).toBe(1);
    expect(await limit({ ...RULE, name: "other" }, "1.1.1.1", now)).toBe(1);
  });

  it("counts two tries at once as two", async () => {
    const now = at("2026-12-16T10:00:00Z");
    await Promise.all(Array.from({ length: 5 }, () => count1(RULE, "x", now)));
    expect(await triesOf(RULE, "x", now)).toBe(5);
  });

  it("keeps only a hash of who, and lets MongoDB drop the count when its window ends", async () => {
    await limit(RULE, "ada@fowlex.com", at("2026-12-16T10:03:00Z"));
    const [kept] = await RateLimitModel.find().lean();
    expect(kept._id).not.toContain("ada");
    expect(kept.expiresAt).toEqual(at("2026-12-16T10:10:00Z"));
  });

  it("treats an email the same whatever its case", async () => {
    const now = at("2026-12-16T10:00:00Z");
    await limit(RULE, "Ada@Fowlex.com ", now);
    expect(await triesOf(RULE, "ada@fowlex.com", now)).toBe(1);
  });
});

describe("ensureUnder", () => {
  it("refuses only once the tries are used, without counting itself", async () => {
    const now = at("2026-12-16T10:00:30Z");
    await ensureUnder(RULE, "x", now);
    expect(await triesOf(RULE, "x", now)).toBe(0);
    for (let i = 0; i < 3; i++) await count1(RULE, "x", now);
    await expect(ensureUnder(RULE, "x", now)).rejects.toMatchObject({ retryAfter: 570 });
  });
});

describe("refusal429", () => {
  it("answers a 429 with Retry-After once over, else null", async () => {
    const now = at("2026-12-16T10:09:30Z");
    for (let i = 0; i < 3; i++) expect(await refusal429(RULE, "x", { now })).toBeNull();
    const response = (await refusal429(RULE, "x", { now }))!;
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(await response.json()).toEqual({
      error: { code: "rate_limited", message: "That's a lot. Try again in 30 seconds.", details: { retryAfter: 30 } },
    });
  });

  it("only looks when told not to count", async () => {
    const now = at("2026-12-16T10:00:00Z");
    expect(await refusal429(RULE, "x", { count: false, now })).toBeNull();
    expect(await triesOf(RULE, "x", now)).toBe(0);
  });

  it("passes on anything that isn't a limit", async () => {
    await expect(refusal429({ ...RULE, window: 0 }, "x")).rejects.toThrow();
  });
});

describe("ipOf", () => {
  it("takes Vercel's address, else the first forwarded one", () => {
    expect(ipOf(new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(ipOf(new Request("https://x", { headers: { "x-forwarded-for": "2.2.2.2, 3.3.3.3" } }))).toBe("2.2.2.2");
    expect(ipOf(new Headers())).toBe("unknown");
  });
});

describe("waitWords", () => {
  it("says the wait plainly", () => {
    expect(waitWords(1)).toBe("Try again in 1 second.");
    expect(waitWords(61)).toBe("Try again in 2 minutes.");
    expect(waitWords(60)).toBe("Try again in 1 minute.");
  });
});

describe("RULES", () => {
  it("each has its own name, a limit and a window", () => {
    const rules = Object.values(RULES);
    expect(new Set(rules.map((r) => r.name)).size).toBe(rules.length);
    for (const r of rules) expect(r.limit > 0 && r.window > 0 && r.message.length > 0).toBe(true);
  });
});
