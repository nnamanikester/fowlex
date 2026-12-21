import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as forgot } from "./forgot/route";
import { POST as accept } from "./invite/route";
import { POST as login } from "./login/route";
import { POST as reset } from "./reset/route";
import { POST as signup } from "./signup/route";
import { POST as signupStep } from "./signup/[action]/route";
import { GET as collection } from "../public/pay/[token]/collections/[id]/route";
import { POST as checkout } from "../public/pay/[token]/checkout/route";
import { GET as pdf } from "../public/pay/[token]/pdf/route";
import { POST as transfer } from "../public/pay/[token]/transfer/route";
import { GET as shop } from "../public/shop/[slug]/route";
import { outbox } from "@/lib/email";
import { count1, type Rule, RULES } from "@/lib/rate-limit";
import { makeMember } from "@/test/actors";
import { makeFarm } from "@/test/farm";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const PASSWORD = "right-password-1";
const post = (path: string, body: unknown, ip = "102.89.1.1") =>
  new Request(`https://app.fowlex.com${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "x-forwarded-for": ip },
  });
const signIn = (email: string, password: string, ip?: string) =>
  login(post("/api/auth/login", { email, password }, ip));

async function seed() {
  const farm = await makeFarm({ name: "Fowlex Farms" });
  await makeMember({ farmId: farm._id, email: "ada@fowlex.com", name: "Ada", role: "owner", password: PASSWORD });
}

describe("signing in, from one address", () => {
  it("refuses the 11th wrong password in 10 minutes, calmly, and the right one works after the wait", async () => {
    await seed();
    // Someone trying passwords against many emails from one address (each account's own lock never trips).
    for (let i = 0; i < 10; i++) {
      const wrong = await signIn(`person${i % 3}@fowlex.com`, "guess");
      expect(wrong.status).toBe(401);
    }
    const eleventh = await signIn("person0@fowlex.com", "guess");
    expect(eleventh.status).toBe(429);
    const wait = Number(eleventh.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(600);
    expect((await eleventh.json()).error).toMatchObject({
      code: "rate_limited",
      message: "That's a lot of wrong tries from here. Try again in 10 minutes.",
    });
    // The right password from that address waits too: the address is what's paused.
    expect((await signIn("ada@fowlex.com", PASSWORD)).status).toBe(429);
    // Another address isn't held up.
    expect((await signIn("ada@fowlex.com", PASSWORD, "102.89.2.2")).status).toBe(200);

    vi.setSystemTime(Date.now() + wait * 1000);
    const after = await signIn("ada@fowlex.com", PASSWORD);
    expect(after.status).toBe(200);
  });

  it("doesn't count right passwords", async () => {
    await seed();
    for (let i = 0; i < 12; i++) expect((await signIn("ada@fowlex.com", PASSWORD)).status).toBe(200);
  });
});

describe("forgot password", () => {
  it("sends three links an hour to one email, then asks to wait, the same whether or not it has an account", async () => {
    await seed();
    for (const email of ["ada@fowlex.com", "nobody@fowlex.com"]) {
      for (let i = 0; i < 3; i++) expect((await forgot(post("/api/auth/forgot", { email }))).status).toBe(200);
      const fourth = await forgot(post("/api/auth/forgot", { email: email.toUpperCase() }));
      expect(fourth.status).toBe(429);
      expect(fourth.headers.get("Retry-After")).toBe("3600");
    }
    expect(outbox().filter((m) => m.to === "ada@fowlex.com")).toHaveLength(3);
  });

  it("holds one address to ten an hour across emails", async () => {
    for (let i = 0; i < 10; i++)
      expect((await forgot(post("/api/auth/forgot", { email: `p${i}@fowlex.com` }))).status).toBe(200);
    expect((await forgot(post("/api/auth/forgot", { email: "p11@fowlex.com" }))).status).toBe(429);
  });
});

describe("other doors", () => {
  it("holds reset links and invites to twenty tries in ten minutes from one address", async () => {
    for (let i = 0; i < 20; i++) {
      expect((await reset(post("/api/auth/reset", { token: "x", password: "long-enough-1" }))).status).toBe(400);
      expect((await accept(post("/api/auth/invite", { token: "x" }))).status).toBe(400);
    }
    expect((await reset(post("/api/auth/reset", { token: "x", password: "long-enough-1" }))).status).toBe(429);
    expect((await accept(post("/api/auth/invite", { token: "x" }))).status).toBe(429);
  }, 60_000);

  it("holds sign-ups to ten an hour from one address", async () => {
    for (let i = 0; i < 10; i++) expect((await signup(post("/api/auth/signup", {}))).status).toBe(400);
    const refused = await signup(post("/api/auth/signup", {}));
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("3600");
  });

  it("holds the email check while signing up", async () => {
    const step = (action: string) =>
      signupStep(post(`/api/auth/signup/${action}`, { email: "a@b.com" }), {
        params: Promise.resolve({ action }),
      });
    for (let i = 0; i < 60; i++) expect((await step("email")).status).toBe(200);
    expect((await step("email")).status).toBe(429);
  });
});

describe("public links", () => {
  /** Uses up `rule` for the test's address. */
  const useUp = (rule: Rule) => Promise.all(Array.from({ length: rule.limit }, () => count1(rule, "102.89.1.1")));
  const get = (path: string) =>
    new Request(`https://app.fowlex.com${path}`, { headers: { "x-forwarded-for": "102.89.1.1" } });

  it("holds a pay link's money steps, its PDF and its checks, and the order page, each to its own limit", async () => {
    await useUp(RULES.payStartIp);
    const token = { params: Promise.resolve({ token: "t" }) };
    expect((await checkout(post("/api/public/pay/t/checkout", {}), token)).status).toBe(429);
    expect((await transfer(post("/api/public/pay/t/transfer", {}), token)).status).toBe(429);

    await useUp(RULES.payPageIp);
    expect((await pdf(get("/api/public/pay/t/pdf"), token)).status).toBe(429);

    await useUp(RULES.payCheckIp);
    const check = await collection(get("/api/public/pay/t/collections/c"), {
      params: Promise.resolve({ token: "t", id: "c" }),
    });
    expect(check.status).toBe(429);
    expect(check.headers.get("Retry-After")).toBeTruthy();

    await useUp(RULES.shopPageIp);
    expect((await shop(get("/api/public/shop/s"), { params: Promise.resolve({ slug: "s" }) })).status).toBe(429);
  });
});
