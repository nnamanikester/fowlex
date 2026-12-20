import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";

import { POST as login } from "./login/route";
import { GET as view, PATCH as save, POST as signUp } from "./signup/route";
import { POST as act } from "./signup/[action]/route";
import { SESSION_COOKIE, SIGNUP_COOKIE, verifySession, verifySignup } from "@/lib/auth/jwt";
import { outbox } from "@/lib/email";
import { createPlan } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { BusinessModel } from "@/models/business";
import { startAtFreshWindow } from "@/test/clock";
import { setupTestDb } from "@/test/db";

// The request's cookies: what the browser sends back.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));

setupTestDb();
// Tries are counted in fixed windows: start each test at a fresh one.
beforeEach(startAtFreshWindow);
afterEach(() => vi.useRealTimers());
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  outbox().length = 0;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const URL_ = "https://app.fowlex.com";
const ADA = {
  name: "Ada Obi",
  phone: "08031234567",
  email: "ada@gmail.com",
  password: "sunrise-poultry-1",
  terms: true,
};
const request = (path: string, method: string, body?: unknown) =>
  new Request(`${URL_}${path}`, {
    method,
    headers: { "user-agent": "Phone", "x-forwarded-for": "1.2.3.4, 10.0.0.1" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const action = (name: string, body: unknown = {}) =>
  act(request(`/api/auth/signup/${name}`, "POST", body), { params: Promise.resolve({ action: name }) });
const cookieOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((c) => c.startsWith(`${name}=`))
    ?.split(";")[0]
    .split("=")[1];
function keep(response: Response) {
  for (const name of [SESSION_COOKIE, SIGNUP_COOKIE]) {
    const value = cookieOf(response, name);
    if (value === undefined) continue;
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
}
const code = () => /\b(\d{6})\b/.exec(outbox().at(-1)!.text)![1];

describe("signing up through the API", () => {
  it("makes the account with a sign-up cookie, saves each screen, and signs in to the business it makes", async () => {
    await createPlan({
      name: "Starter",
      monthlyKobo: 2_500_000,
      yearlyKobo: 25_000_000,
      farmsIncluded: 1,
      trial: { on: true, days: 14 },
      isDefault: true,
    });
    expect((await action("email", { email: "ada@gmail.com" })).status).toBe(200);
    const made = await signUp(request("/api/auth/signup", "POST", { ...ADA, plan: "starter" }));
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({ email: "ada@gmail.com", emailConfirmed: false, step: "code" });
    expect(await verifySignup(cookieOf(made, SIGNUP_COOKIE))).toMatchObject({ sessionVersion: 0 });
    expect(cookieOf(made, SESSION_COOKIE)).toBeUndefined();
    keep(made);

    // The same email can't sign up twice.
    const twice = await signUp(request("/api/auth/signup", "POST", ADA));
    expect(twice.status).toBe(409);
    expect((await action("email", { email: "ada@gmail.com" })).status).toBe(409);

    expect((await action("confirm", { code: code() })).status).toBe(200);
    const saved = await save(
      request("/api/auth/signup", "PATCH", { businessName: "Sunrise Poultry", keeps: ["broilers"], step: "keeps" }),
    );
    expect(await saved.json()).toMatchObject({
      emailConfirmed: true,
      step: "keeps",
      answers: { businessName: "Sunrise Poultry" },
    });
    expect(await (await view()).json()).toMatchObject({ answers: { keeps: ["broilers"], plan: "starter" } });

    const business = await action("business");
    expect(business.status).toBe(201);
    expect(await business.json()).toEqual({ home: "/setup" });
    const session = await verifySession(cookieOf(business, SESSION_COOKIE));
    expect(session).toMatchObject({ role: "owner" });
    expect(cookieOf(business, SIGNUP_COOKIE)).toBe("");
    expect(await BusinessModel.countDocuments({ name: "Sunrise Poultry" }).setOptions(ALL_BUSINESSES)).toBe(1);
  });

  it("answers 401 to sign-up's screens without the cookie, and 404 for a step that isn't one", async () => {
    expect((await view()).status).toBe(401);
    expect((await save(request("/api/auth/signup", "PATCH", { farms: "1" }))).status).toBe(401);
    expect((await action("business")).status).toBe(401);
    expect((await action("code")).status).toBe(401);
    expect((await action("nope")).status).toBe(404);
  });

  it("sends the code again, fixes the email, and confirms from the email's button", async () => {
    const made = await signUp(request("/api/auth/signup", "POST", ADA));
    keep(made);
    expect((await action("code")).status).toBe(429);
    const moved = await action("change-email", { email: "ada.obi@gmail.com" });
    expect(await moved.json()).toMatchObject({ sentTo: "ada.obi@gmail.com" });
    const token = new URL(/https?:\/\/\S*confirm-email\S*/.exec(outbox().at(-1)!.text)![0]).searchParams.get("token");
    jar.clear();
    expect((await action("link", { token: "nope" })).status).toBe(400);
    expect(await (await action("link", { token })).json()).toEqual({ confirmed: true });
    expect((await AccountModel.findOne({ email: "ada.obi@gmail.com" }).lean())!.emailConfirmedAt).toBeInstanceOf(Date);
  });

  it("lets someone signed in confirm later, from inside the app", async () => {
    const made = await signUp(request("/api/auth/signup", "POST", ADA));
    keep(made);
    await save(request("/api/auth/signup", "PATCH", { businessName: "Sunrise Poultry", keeps: ["layers"] }));
    keep(await action("business"));
    jar.delete(SIGNUP_COOKIE);
    expect((await action("confirm", { code: code() })).status).toBe(200);
    jar.clear();
    expect((await action("confirm", { code: "123456" })).status).toBe(401);
  });

  it("sends someone who stopped before choosing a plan back to sign-up when they sign in", async () => {
    await signUp(request("/api/auth/signup", "POST", ADA));
    const signedIn = await login(request("/api/auth/login", "POST", { email: ADA.email, password: ADA.password }));
    expect(await signedIn.json()).toEqual({ name: "Ada Obi", signup: true, home: "/auth/signup" });
    expect(await verifySignup(cookieOf(signedIn, SIGNUP_COOKIE))).toMatchObject({ sessionVersion: 0 });
    expect(cookieOf(signedIn, SESSION_COOKIE)).toBeUndefined();
  });
});
