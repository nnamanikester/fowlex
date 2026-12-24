import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";

import { POST as choose } from "./choose/route";
import { POST as accept } from "./invite/route";
import { POST as forgot } from "./forgot/route";
import { POST as login } from "./login/route";
import { POST as reset } from "./reset/route";
import { GET as expired } from "./session/expired/route";
import { DELETE as signOut } from "./session/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { ACCOUNT_COOKIE, SESSION_COOKIE, signAccount, verifyAccount, verifySession } from "@/lib/auth/jwt";
import { outbox } from "@/lib/email";
import { inviteUser } from "@/lib/users/service";
import { AccountModel } from "@/models/account";
import { UserModel } from "@/models/user";
import { makeMember } from "@/test/actors";
import { makeFarm } from "@/test/farm";
import { startAtFreshWindow } from "@/test/clock";
import { setupTestDb } from "@/test/db";

// The request's cookies: what the browser sends back.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
}));

setupTestDb();
// Tries are counted in fixed windows: start each test at a fresh one.
beforeEach(startAtFreshWindow);
afterEach(() => vi.useRealTimers());
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const URL_ = "https://app.fowlex.com";
const PASSWORD = "right-password-1";
const post = (path: string, body: unknown) =>
  new Request(`${URL_}${path}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
const cookieOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((c) => c.startsWith(`${name}=`))
    ?.split(";")[0]
    .split("=")[1];
const sessionOf = (response: Response) => verifySession(cookieOf(response, SESSION_COOKIE));
/** Keeps the cookies a response set, as a browser would. */
function keep(response: Response) {
  for (const name of [SESSION_COOKIE, ACCOUNT_COOKIE]) {
    const value = cookieOf(response, name);
    if (value === undefined) continue;
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
}

async function seed(overrides: Partial<Parameters<typeof makeMember>[0]> = {}, business = "Fowlex Farms") {
  const farm = await makeFarm({ name: business });
  const user = await makeMember({
    farmId: farm._id,
    email: "ada@fowlex.com",
    name: "Ada",
    role: "owner",
    password: PASSWORD,
    ...overrides,
  });
  return { farm, user };
}
const linkTo = (email: string) =>
  new URL(
    outbox()
      .findLast((m) => m.to === email)!
      .text.match(/https?:\/\/\S+/)![0],
  ).searchParams.get("token")!;
const signIn = () => login(post("/api/auth/login", { email: "ada@fowlex.com", password: PASSWORD }));

describe("POST /api/auth/login", () => {
  it("signs someone in one business straight into it, with an httpOnly session cookie", async () => {
    const { user } = await seed();
    const response = await signIn();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "Ada", role: "owner", home: "/today" });
    expect(response.headers.getSetCookie()[0]).toMatch(/HttpOnly/i);
    expect(await sessionOf(response)).toEqual({
      sessionId: expect.any(String),
      userId: user.id,
      accountId: String(user.accountId),
      sessionVersion: 0,
      memberVersion: 0,
      role: "owner",
    });
    expect(cookieOf(response, ACCOUNT_COOKIE)).toBe("");
  });

  it("answers 400 for missing fields or a body that isn't JSON", async () => {
    expect((await login(post("/api/auth/login", { email: "a" }))).status).toBe(400);
    expect((await login(post("/api/auth/login", "{not json"))).status).toBe(400);
  });

  it("answers 401, then 429 when locked, without a cookie", async () => {
    await seed();
    const wrong = () => login(post("/api/auth/login", { email: "ada@fowlex.com", password: "wrong" }));
    const first = await wrong();
    expect(first.status).toBe(401);
    expect((await first.json()).error.code).toBe("invalid_credentials");
    expect(first.headers.getSetCookie()).toEqual([]);
    for (let i = 0; i < 4; i++) await wrong();
    const locked = await wrong();
    expect(locked.status).toBe(429);
    expect((await locked.json()).error.message).toMatch(/Try again in 15 minutes/);
  });

  it("answers 403 for a turned-off membership with the right password", async () => {
    await seed({ status: "disabled" });
    const response = await signIn();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("disabled");
  });
});

describe("choosing a business", () => {
  /** Ada owns Fowlex Farms and keeps the books at Green Acres; one login for both. */
  async function twoBusinesses() {
    const fowlex = await seed();
    const green = await seed({ role: "finance" }, "Green Acres");
    return { fowlex: fowlex.user, green: green.user };
  }

  it("asks someone in several businesses which to open, and opens only one of theirs", async () => {
    const { fowlex, green } = await twoBusinesses();
    const signedIn = await signIn();
    expect(await signedIn.json()).toEqual({ name: "Ada", choose: true, home: "/auth/choose" });
    // No session yet: only proof of the password, for choosing.
    expect(await sessionOf(signedIn)).toBeNull();
    expect(await verifyAccount(cookieOf(signedIn, ACCOUNT_COOKIE))).toEqual({
      accountId: String(fowlex.accountId),
      sessionVersion: 0,
    });
    keep(signedIn);

    // Someone else's membership is nowhere to be found.
    const { user: stranger } = await seed({ email: "bola@else.ng" }, "Elsewhere");
    const theirs = await choose(post("/api/auth/choose", { membershipId: stranger.id }));
    expect(theirs.status).toBe(404);
    expect(await sessionOf(theirs)).toBeNull();
    expect((await choose(post("/api/auth/choose", { membershipId: "nope" }))).status).toBe(404);

    const opened = await choose(post("/api/auth/choose", { membershipId: green.id }));
    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({ home: "/" });
    expect(await sessionOf(opened)).toMatchObject({ userId: green.id, role: "finance" });
    // The choosing token is spent, and the other business's farm is forgotten.
    expect(cookieOf(opened, ACCOUNT_COOKIE)).toBe("");
    expect(opened.headers.getSetCookie().some((c) => /^fowlex_farm=;.*Max-Age=0/i.test(c))).toBe(true);
  });

  it("switches business from a session, without a password, to the same account's only", async () => {
    const { fowlex, green } = await twoBusinesses();
    const signedIn = await signIn();
    keep(signedIn);
    keep(await choose(post("/api/auth/choose", { membershipId: fowlex.id })));
    jar.delete(ACCOUNT_COOKIE);
    expect(jar.has(SESSION_COOKIE)).toBe(true);

    const switched = await choose(post("/api/auth/choose", { membershipId: green.id }));
    expect(await sessionOf(switched)).toMatchObject({ userId: green.id, accountId: String(green.accountId) });

    // A membership turned off can't be opened.
    await UserModel.updateOne({ _id: green._id, businessId: green.businessId }, { status: "disabled" });
    expect((await choose(post("/api/auth/choose", { membershipId: green.id }))).status).toBe(404);
  });

  it("refuses anyone who hasn't proven a password, and a choosing token from before a reset", async () => {
    const { green } = await twoBusinesses();
    const nobody = await choose(post("/api/auth/choose", { membershipId: green.id }));
    expect(nobody.status).toBe(401);
    jar.set(ACCOUNT_COOKIE, await signAccount({ accountId: String(green.accountId), sessionVersion: 0 }));
    await AccountModel.updateOne({ _id: green.accountId }, { $inc: { sessionVersion: 1 } });
    expect((await choose(post("/api/auth/choose", { membershipId: green.id }))).status).toBe(401);
    expect((await choose(post("/api/auth/choose", "{oops"))).status).toBe(401);
  });
});

describe("sessions", () => {
  it("DELETE /api/auth/session clears the cookies, and logs who signed out", async () => {
    const { user } = await seed();
    keep(await signIn());
    const response = await signOut();
    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()[0]).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Max-Age=0`, "i"));
    expect(response.headers.getSetCookie()[1]).toMatch(new RegExp(`^${ACCOUNT_COOKIE}=;.*Max-Age=0`, "i"));
    const { AuditLogModel } = await import("@/models/audit-log");
    expect(
      (await AuditLogModel.find({ businessId: user.businessId, docId: user._id }).lean()).map((e) => e.event),
    ).toContain("signed_out");
  });

  it("GET /api/auth/session/expired clears it and goes to sign in", async () => {
    const response = await expired(new Request(`${URL_}/api/auth/session/expired`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${URL_}/auth/login?reason=expired`);
    expect(response.headers.getSetCookie()[0]).toMatch(/Max-Age=0/i);
  });
});

describe("password reset routes", () => {
  it("forgot: 400 without an email, the same 200 whether or not it exists", async () => {
    await seed();
    expect((await forgot(post("/api/auth/forgot", {}))).status).toBe(400);
    const known = await forgot(post("/api/auth/forgot", { email: "ada@fowlex.com" }));
    const unknown = await forgot(post("/api/auth/forgot", { email: "nobody@fowlex.com" }));
    expect([known.status, unknown.status]).toEqual([200, 200]);
    expect(await known.json()).toEqual(await unknown.json());
    expect(linkTo("ada@fowlex.com")).toBeTruthy();
  });

  it("reset: refuses a short password or a bad link, and signs in on success", async () => {
    const { user } = await seed();
    await forgot(post("/api/auth/forgot", { email: "ada@fowlex.com" }));
    const token = linkTo("ada@fowlex.com");

    const short = await reset(post("/api/auth/reset", { token, password: "short" }));
    expect(short.status).toBe(400);
    expect((await short.json()).error).toMatchObject({ code: "weak_password", field: "password" });
    expect((await reset(post("/api/auth/reset", { token: "nope", password: "new-password-123" }))).status).toBe(400);

    const ok = await reset(post("/api/auth/reset", { token, password: "new-password-123" }));
    expect(ok.status).toBe(200);
    expect(await sessionOf(ok)).toMatchObject({ userId: user.id, sessionVersion: 1, role: "owner" });
  });

  it("reset: someone in several businesses goes on to choose one", async () => {
    await seed();
    await seed({ role: "staff" }, "Green Acres");
    await forgot(post("/api/auth/forgot", { email: "ada@fowlex.com" }));
    const ok = await reset(post("/api/auth/reset", { token: linkTo("ada@fowlex.com"), password: "new-password-123" }));
    expect(await ok.json()).toMatchObject({ choose: true, home: "/auth/choose" });
    expect(await verifyAccount(cookieOf(ok, ACCOUNT_COOKIE))).toMatchObject({ sessionVersion: 1 });
  });
});

describe("POST /api/auth/invite", () => {
  const ownerOf = (user: Awaited<ReturnType<typeof seed>>["user"], farm: { _id: unknown }): CurrentUser => ({
    id: user.id,
    accountId: String(user.accountId),
    businessId: String(user.businessId),
    farmId: String(farm._id),
    access: { allFarms: true, farmIds: [] },
    name: "Ada",
    email: user.email,
    role: "owner",
  });

  it("validates, then creates the account, signs in and says where to go", async () => {
    const { user, farm } = await seed();
    await inviteUser(ownerOf(user, farm), { email: "tunde@fowlex.com", role: "staff" }, URL_);
    const token = linkTo("tunde@fowlex.com");

    const noName = await accept(post("/api/auth/invite", { token, name: "", password: "tunde-password-1" }));
    expect((await noName.json()).error).toMatchObject({ code: "invalid_name", field: "name" });
    const weak = await accept(post("/api/auth/invite", { token, name: "Tunde", password: "x" }));
    expect((await weak.json()).error).toMatchObject({ code: "weak_password", field: "password" });
    const bad = await accept(post("/api/auth/invite", { token: "nope", name: "Tunde", password: "tunde-password-1" }));
    expect((await bad.json()).error.code).toBe("invalid_link");

    const ok = await accept(post("/api/auth/invite", { token, name: "Tunde", password: "tunde-password-1" }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ home: "/log" });
    expect((await sessionOf(ok))?.role).toBe("staff");
  });

  it("asks someone already on Fowlex for their password, and adds the business to their login", async () => {
    const { user, farm } = await seed({ email: "owner@green.ng" }, "Green Acres");
    const { user: ada } = await seed();
    await inviteUser(ownerOf(user, farm), { email: "ada@fowlex.com", role: "manager" }, URL_);
    const token = linkTo("ada@fowlex.com");

    const wrong = await accept(post("/api/auth/invite", { token, name: "Ada", password: "a-new-password-1" }));
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error).toMatchObject({ code: "invalid_credentials", field: "password" });

    const ok = await accept(post("/api/auth/invite", { token, password: PASSWORD }));
    expect(ok.status).toBe(200);
    const session = (await sessionOf(ok))!;
    expect(session).toMatchObject({ accountId: String(ada.accountId), role: "manager" });
    expect(session.userId).not.toBe(ada.id);
    // The link worked once.
    expect((await accept(post("/api/auth/invite", { token, password: PASSWORD }))).status).toBe(400);
  });

  it("lets someone signed in as the invited account join without a password, and says when it's locked", async () => {
    const { user, farm } = await seed({ email: "owner@green.ng" }, "Green Acres");
    await seed();
    await inviteUser(ownerOf(user, farm), { email: "ada@fowlex.com", role: "staff" }, URL_);
    const token = linkTo("ada@fowlex.com");

    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { lockedUntil: new Date(Date.now() + 60_000) });
    const locked = await accept(post("/api/auth/invite", { token, password: PASSWORD }));
    expect(locked.status).toBe(429);
    expect((await locked.json()).error.message).toMatch(/Try again in 1 minute,/);
    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { lockedUntil: null });

    keep(await signIn());
    const ok = await accept(post("/api/auth/invite", { token }));
    expect(ok.status).toBe(200);
    expect((await sessionOf(ok))?.role).toBe("staff");
  });

  it("says when the account is turned off or already in the business", async () => {
    const { user, farm } = await seed({ email: "owner@green.ng" }, "Green Acres");
    await seed();
    const owner = ownerOf(user, farm);
    await inviteUser(owner, { email: "ada@fowlex.com", role: "staff" }, URL_);
    const token = linkTo("ada@fowlex.com");
    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { status: "disabled" });
    const off = await accept(post("/api/auth/invite", { token, password: PASSWORD }));
    expect([off.status, (await off.json()).error.code]).toEqual([403, "disabled"]);
    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { status: "active" });

    await makeMember({ businessId: user.businessId, email: "ada@fowlex.com", name: "Ada", role: "sales" });
    const again = await accept(post("/api/auth/invite", { token, password: PASSWORD }));
    expect([again.status, (await again.json()).error.code]).toEqual([409, "already_member"]);
  });
});

describe("auth bodies that aren't JSON", () => {
  it("get the validation answer, not a crash", async () => {
    const raw = (path: string) => new Request(`${URL_}${path}`, { method: "POST", body: "{oops" });
    expect((await forgot(raw("/api/auth/forgot"))).status).toBe(400);
    expect((await (await reset(raw("/api/auth/reset"))).json()).error.code).toBe("weak_password");
    expect((await (await accept(raw("/api/auth/invite"))).json()).error.code).toBe("invalid_link");
  });
});
