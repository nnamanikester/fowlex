import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";

import { POST as code } from "./sign-in/code/route";
import { POST as confirm } from "./sign-in/enrol/confirm/route";
import { POST as enrol } from "./sign-in/enrol/route";
import { POST as password } from "./sign-in/route";
import { GET as expired } from "./session/expired/route";
import { DELETE as signOut } from "./session/route";
import { getAdmin, requireAdmin, requireAdminPage } from "@/lib/admin/guard";
import { ADMIN_COOKIE, ADMIN_PENDING_COOKIE, signAdminSession, verifyAdminSession } from "@/lib/admin/session";
import { base32Decode, hotp, stepAt } from "@/lib/admin/totp";
import { SESSION_COOKIE, signSession } from "@/lib/auth/jwt";
import { PlatformUserModel } from "@/models/platform-user";
import { ADMIN_PASSWORD, codeAt, makePlatformUser, TEST_RECOVERY, ensureTotpKey } from "@/test/admin";
import { startAtFreshWindow } from "@/test/clock";
import { setupTestDb } from "@/test/db";

// The request: its cookies (what the browser sends back) and its host.
const jar = vi.hoisted(() => new Map<string, string>());
const request = vi.hoisted(() => ({ host: "admin.fowlex.com" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: request.host }),
}));
const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  }),
}));
vi.mock("next/navigation", () => navigation);

setupTestDb();
// Tries are counted in fixed windows: start each test at a fresh one.
beforeEach(startAtFreshWindow);
afterEach(() => vi.useRealTimers());
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  request.host = "admin.fowlex.com";
  ensureTotpKey();
});

const ORIGIN = "https://admin.fowlex.com";
const post = (path: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body ?? {}),
  });
const cookieOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((c) => c.startsWith(`${name}=`))
    ?.split(";")[0]
    .split("=")[1];
/** Keeps the cookies a response set, as a browser would. */
function keep(response: Response) {
  for (const name of [ADMIN_COOKIE, ADMIN_PENDING_COOKIE]) {
    const value = cookieOf(response, name);
    if (value === undefined) continue;
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response;
}
const signIn = async (email = "ada@fowlex.com", pw = ADMIN_PASSWORD) =>
  keep(await password(post("/api/sign-in", { email, password: pw })));
const sendCode = async (body: unknown) => keep(await code(post("/api/sign-in/code", body)));

describe("signing in to the console", () => {
  it("takes the password, then the code, and only then sets a session", async () => {
    const user = await makePlatformUser();
    const first = await signIn();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ next: "code", methods: { code: true, passkey: false } });
    // The password alone opens nothing.
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
    expect(jar.has(ADMIN_PENDING_COOKIE)).toBe(true);
    expect(await getAdmin()).toBeNull();

    const second = await sendCode({ code: codeAt(Date.now()) });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ home: "/", recoveryCodesLeft: null });
    expect(second.headers.getSetCookie().find((c) => c.startsWith(`${ADMIN_COOKIE}=`))).toMatch(
      /HttpOnly.*SameSite=lax/i,
    );
    expect(second.headers.getSetCookie().join()).not.toMatch(/Domain=/i);
    expect(jar.has(ADMIN_PENDING_COOKIE)).toBe(false);
    expect(await verifyAdminSession(jar.get(ADMIN_COOKIE))).toMatchObject({ adminId: user.id, sessionVersion: 0 });
    expect(await requireAdmin()).toEqual({
      id: user.id,
      name: "Ada Obi",
      email: "ada@fowlex.com",
      role: "super_admin",
    });
  });

  it("keeps them signed in for 30 days when they ask, through the code step", async () => {
    const user = await makePlatformUser();
    keep(await password(post("/api/sign-in", { email: "ada@fowlex.com", password: ADMIN_PASSWORD, remember: true })));
    const second = await sendCode({ code: codeAt(Date.now()) });
    expect(second.status).toBe(200);
    expect(second.headers.getSetCookie().find((c) => c.startsWith(`${ADMIN_COOKIE}=`))).toMatch(/Max-Age=2592000/i);
    expect(await verifyAdminSession(jar.get(ADMIN_COOKIE))).toMatchObject({ adminId: user.id, remember: true });
    // Without ticking it: eight hours, as before.
    jar.clear();
    await signIn();
    const plain = await sendCode({ code: codeAt(Date.now() + 30_000) });
    expect(plain.headers.getSetCookie().find((c) => c.startsWith(`${ADMIN_COOKIE}=`))).toMatch(/Max-Age=28800/i);
    expect(await verifyAdminSession(jar.get(ADMIN_COOKIE))).toMatchObject({ remember: false });
  });

  it("can't be done without a code: no pending sign-in, no code, a wrong one or a replayed one", async () => {
    await makePlatformUser();
    // Straight to the code, no password first.
    expect(await (await sendCode({ code: codeAt(Date.now()) })).json()).toMatchObject({
      error: { code: "start_again" },
    });
    await signIn();
    expect((await sendCode({})).status).toBe(400);
    const wrong = await sendCode({ code: "000000" });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error.code).toBe("invalid");
    expect(jar.has(ADMIN_COOKIE)).toBe(false);

    const used = codeAt(Date.now());
    expect((await sendCode({ code: used })).status).toBe(200);
    // Signed out, then the same code again from the password step: refused.
    keep(await signOut());
    await signIn();
    const replay = await sendCode({ code: used });
    expect(replay.status).toBe(401);
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
  });

  it("answers 400 for missing fields and 401 for a wrong password", async () => {
    await makePlatformUser();
    expect((await password(post("/api/sign-in", { email: "ada@fowlex.com" }))).status).toBe(400);
    expect((await password(post("/api/sign-in", "{not json"))).status).toBe(400);
    const wrong = await signIn("ada@fowlex.com", "wrong");
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error.message).toMatch(/don't match/);
    expect(wrong.headers.getSetCookie()).toEqual([]);
  });

  it("locks after five wrong tries, passwords and codes together", async () => {
    await makePlatformUser();
    await signIn("ada@fowlex.com", "wrong");
    await signIn("ada@fowlex.com", "wrong");
    await signIn();
    await sendCode({ code: "000000" });
    await sendCode({ code: "000001" });
    const locked = await sendCode({ code: "000002" });
    expect(locked.status).toBe(429);
    expect((await locked.json()).error.message).toMatch(/paused for 15 minutes/);
    expect((await sendCode({ code: codeAt(Date.now()) })).status).toBe(429);
    // Locked out of the password step too.
    expect((await signIn()).status).toBe(429);
  });

  it("answers 403 for someone turned off, and ends a sign-in half done", async () => {
    const user = await makePlatformUser();
    await signIn();
    await PlatformUserModel.updateOne({ _id: user._id }, { status: "disabled" });
    const halfway = await sendCode({ code: codeAt(Date.now()) });
    expect((await halfway.json()).error.code).toBe("start_again");
    expect(jar.has(ADMIN_PENDING_COOKIE)).toBe(false);
    const again = await signIn();
    expect(again.status).toBe(403);
    expect((await again.json()).error.code).toBe("disabled");
  });

  it("takes a recovery code once", async () => {
    await makePlatformUser();
    await signIn();
    const first = await sendCode({ recoveryCode: TEST_RECOVERY[0] });
    expect(await first.json()).toEqual({ home: "/", recoveryCodesLeft: 1 });
    keep(await signOut());
    await signIn();
    const again = await sendCode({ recoveryCode: TEST_RECOVERY[0] });
    expect(again.status).toBe(401);
    expect((await again.json()).error.message).toMatch(/used already/);
  });
});

describe("rate limits on the console's sign-in", () => {
  it("refuses an address after ten wrong passwords or codes in ten minutes, with Retry-After", async () => {
    await makePlatformUser();
    for (let i = 0; i < 10; i++) expect((await signIn(`staff${i}@fowlex.com`, "wrong")).status).toBe(401);
    const refused = await signIn();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await refused.json()).error.code).toBe("rate_limited");
  });

  it("counts wrong codes too", async () => {
    await makePlatformUser();
    await signIn();
    // Four wrong codes lock nothing yet (the lock is five in a row); the address has had four.
    for (let i = 0; i < 4; i++) expect((await sendCode({ code: "000000" })).status).toBe(401);
    for (let i = 0; i < 6; i++) await signIn(`staff${i}@fowlex.com`, "wrong");
    expect((await sendCode({ code: codeAt(Date.now()) })).status).toBe(429);
  });
});

describe("enrolling at first sign-in", () => {
  it("sends someone without an authenticator through it before any access, then shows recovery codes once", async () => {
    const user = await makePlatformUser({ enrolled: false, mustChangePassword: true });
    expect(await (await signIn()).json()).toEqual({ next: "enrol", methods: { code: false, passkey: false } });
    // The code step isn't open to them.
    expect((await (await sendCode({ code: "123456" })).json()).error.code).toBe("start_again");
    await signIn();

    const started = await enrol();
    expect(started.headers.get("cache-control")).toBe("no-store");
    const { secret, uri, qr, mustChangePassword } = await started.json();
    expect(uri).toContain(secret);
    expect(qr.size).toBeGreaterThanOrEqual(21);
    expect(qr.path).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(mustChangePassword).toBe(true);
    expect(await getAdmin()).toBeNull();

    const right = hotp(base32Decode(secret), stepAt(Date.now()));
    const short = keep(await confirm(post("/api/sign-in/enrol/confirm", { code: right, password: "short" })));
    expect(await short.json()).toMatchObject({ error: { code: "weak_password", field: "password" } });
    const same = keep(await confirm(post("/api/sign-in/enrol/confirm", { code: right, password: ADMIN_PASSWORD })));
    expect((await same.json()).error.code).toBe("same_password");
    const wrong = keep(
      await confirm(post("/api/sign-in/enrol/confirm", { code: "000000", password: "a-new-password-1" })),
    );
    expect((await wrong.json()).error.code).toBe("invalid");
    expect((await confirm(post("/api/sign-in/enrol/confirm", {}))).status).toBe(400);

    const done = keep(await confirm(post("/api/sign-in/enrol/confirm", { code: right, password: "a-new-password-1" })));
    expect(done.status).toBe(200);
    const { recoveryCodes } = await done.json();
    expect(recoveryCodes).toHaveLength(10);
    expect((await requireAdmin()).id).toBe(user.id);

    // Done: enrolment is closed, and the new password is the one that works.
    keep(await signOut());
    expect((await signIn("ada@fowlex.com", ADMIN_PASSWORD)).status).toBe(401);
    expect(await (await signIn("ada@fowlex.com", "a-new-password-1")).json()).toEqual({
      next: "code",
      methods: { code: true, passkey: false },
    });
    expect((await (await enrol()).json()).error.code).toBe("start_again");
  });

  it("needs the password step first", async () => {
    await makePlatformUser({ enrolled: false });
    expect((await (await enrol()).json()).error.code).toBe("start_again");
    expect((await (await confirm(post("/api/sign-in/enrol/confirm", { code: "123456" }))).json()).error.code).toBe(
      "start_again",
    );
  });
});

describe("sessions", () => {
  async function signedIn(fields: Parameters<typeof makePlatformUser>[0] = {}) {
    const user = await makePlatformUser(fields);
    jar.set(
      ADMIN_COOKIE,
      await signAdminSession({
        adminId: user.id,
        sessionVersion: user.sessionVersion,
        authTime: Math.floor(Date.now() / 1000),
      }),
    );
    return user;
  }

  it("end when the person is turned off, their sessions are ended, or their authenticator is reset", async () => {
    const user = await signedIn();
    expect(await getAdmin()).not.toBeNull();
    await PlatformUserModel.updateOne({ _id: user._id }, { $inc: { sessionVersion: 1 } });
    expect(await getAdmin()).toBeNull();

    jar.clear();
    const other = await signedIn({ email: "bo@fowlex.com" });
    await PlatformUserModel.updateOne({ _id: other._id }, { status: "disabled" });
    expect(await getAdmin()).toBeNull();

    jar.clear();
    const third = await signedIn({ email: "cy@fowlex.com" });
    await PlatformUserModel.updateOne({ _id: third._id }, { totpEnabledAt: null });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 401 });
  });

  it("end after 30 idle minutes", async () => {
    const user = await makePlatformUser();
    const now = Date.now();
    jar.set(
      ADMIN_COOKIE,
      await signAdminSession(
        { adminId: user.id, sessionVersion: 0, authTime: Math.floor(now / 1000) - 3600 },
        now - 31 * 60_000,
      ),
    );
    expect(await getAdmin()).toBeNull();
  });

  it("are never a business session, and a business session is never theirs", async () => {
    await makePlatformUser();
    jar.set(
      SESSION_COOKIE,
      await signSession({ userId: "u1", accountId: "a1", sessionVersion: 0, memberVersion: 0, role: "owner" }),
    );
    // A business owner's token, even put in the admin cookie, is refused.
    jar.set(ADMIN_COOKIE, jar.get(SESSION_COOKIE)!);
    expect(await getAdmin()).toBeNull();
    await expect(requireAdmin()).rejects.toMatchObject({ status: 401 });
  });

  it("send a page to sign in through the route that clears the cookie", async () => {
    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT /api/session/expired");
    await signedIn();
    expect((await requireAdminPage()).email).toBe("ada@fowlex.com");

    jar.set(ADMIN_COOKIE, "stale");
    const response = await expired(new Request(`${ORIGIN}/api/session/expired`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/sign-in?reason=expired`);
    expect(cookieOf(response, ADMIN_COOKIE)).toBe("");
  });

  it("sign out clears both cookies", async () => {
    await signedIn();
    const response = await signOut();
    expect(response.status).toBe(204);
    expect(cookieOf(response, ADMIN_COOKIE)).toBe("");
    expect(cookieOf(response, ADMIN_PENDING_COOKIE)).toBe("");
  });
});

describe("off the admin host", () => {
  it("the console's pages and APIs don't exist", async () => {
    await makePlatformUser();
    request.host = "app.fowlex.com";
    const response = await signIn();
    expect(response.status).toBe(404);
    expect(jar.has(ADMIN_PENDING_COOKIE)).toBe(false);
    expect((await signOut()).status).toBe(404);
    await expect(requireAdminPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
