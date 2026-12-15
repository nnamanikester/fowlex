import { describe, expect, it } from "vitest";

import {
  ADMIN_COOKIE,
  adminCookie,
  clearedAdminCookie,
  isAdminHost,
  pendingCookie,
  refreshDue,
  signAdminSession,
  signPending,
  verifyAdminSession,
  verifyPending,
} from "./session";
import { signAccount, signSession, verifyAccount, verifySession } from "@/lib/auth/jwt";

process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";

const T0 = new Date("2026-12-14T09:00:00Z").getTime();
const min = (n: number) => n * 60_000;
const authTime = T0 / 1000;
const session = (now = T0) => signAdminSession({ adminId: "p1", sessionVersion: 2, authTime }, now);

describe("admin sessions", () => {
  it("carry who, their session version and when they signed in", async () => {
    expect(await verifyAdminSession(await session(), T0 + min(1))).toEqual({
      adminId: "p1",
      sessionVersion: 2,
      authTime,
      issuedAt: authTime,
      remember: false,
    });
  });

  it("end after 30 minutes without a request", async () => {
    const token = await session();
    expect(await verifyAdminSession(token, T0 + min(29))).not.toBeNull();
    expect(await verifyAdminSession(token, T0 + min(31))).toBeNull();
  });

  it("stay alive while used, re-signed on each request, but never past 8 hours", async () => {
    let token = await session();
    let now = T0;
    // A request every 20 minutes for seven and a half hours.
    while (now < T0 + min(7 * 60 + 30)) {
      now += min(20);
      const claims = await verifyAdminSession(token, now);
      expect(claims, `alive at ${(now - T0) / 60_000} min`).not.toBeNull();
      expect(refreshDue(claims!, now)).toBe(true);
      token = await signAdminSession(claims!, now);
      expect((await verifyAdminSession(token, now))!.authTime).toBe(authTime);
    }
    expect(await verifyAdminSession(token, T0 + min(8 * 60 + 1))).toBeNull();
  });

  it("last 30 days when remembered, idle or not, and keep being remembered when re-signed", async () => {
    const day = min(24 * 60);
    const token = await signAdminSession({ adminId: "p1", sessionVersion: 2, authTime, remember: true }, T0);
    // Untouched for 29 days: still signed in.
    const claims = await verifyAdminSession(token, T0 + 29 * day);
    expect(claims).toMatchObject({ adminId: "p1", remember: true });
    const again = await signAdminSession(claims!, T0 + 29 * day);
    expect(await verifyAdminSession(again, T0 + 29 * day)).toMatchObject({ remember: true, authTime });
    // Thirty days from signing in, it ends however much it's used.
    expect(await verifyAdminSession(again, T0 + 30 * day + min(1))).toBeNull();
    // A token that wasn't remembered can't become one: the claim is signed.
    expect(await verifyAdminSession(await session(), T0 + min(31))).toBeNull();
  });

  it("aren't re-signed more than once a minute", async () => {
    const claims = (await verifyAdminSession(await session(), T0 + 30_000))!;
    expect(refreshDue(claims, T0 + 30_000)).toBe(false);
    expect(refreshDue(claims, T0 + 60_000)).toBe(true);
  });

  it("refuse a forged, empty or future token", async () => {
    expect(await verifyAdminSession(undefined)).toBeNull();
    expect(await verifyAdminSession("forged.token.here")).toBeNull();
    expect(await verifyAdminSession(await session(T0 + min(10)), T0)).toBeNull();
  });

  it("never pass as a business session, nor a business session as theirs", async () => {
    const admin = await session(Date.now());
    expect(await verifySession(admin)).toBeNull();
    expect(await verifyAccount(admin)).toBeNull();
    const business = await signSession({
      userId: "u1",
      accountId: "a1",
      sessionVersion: 0,
      memberVersion: 0,
      role: "owner",
    });
    expect(await verifyAdminSession(business)).toBeNull();
    expect(await verifyPending(business)).toBeNull();
    expect(await verifyAdminSession(await signAccount({ accountId: "a1", sessionVersion: 0 }))).toBeNull();
  });
});

describe("pending sign-ins", () => {
  it("say who and what comes next, for ten minutes", async () => {
    const token = await signPending({ adminId: "p1", sessionVersion: 0, stage: "enrol" }, T0);
    expect(await verifyPending(token, T0 + min(9))).toEqual({
      adminId: "p1",
      sessionVersion: 0,
      stage: "enrol",
      remember: false,
    });
    const remembered = await signPending({ adminId: "p1", sessionVersion: 0, stage: "code", remember: true }, T0);
    expect(await verifyPending(remembered, T0)).toMatchObject({ remember: true });
    expect(await verifyPending(token, T0 + min(11))).toBeNull();
  });

  it("are no session, and a session is no pending sign-in", async () => {
    const pending = await signPending({ adminId: "p1", sessionVersion: 0, stage: "code" });
    expect(await verifyAdminSession(pending)).toBeNull();
    expect(await verifyPending(await session(Date.now()))).toBeNull();
    expect(await verifyPending(undefined)).toBeNull();
  });
});

describe("cookies", () => {
  it("are httpOnly, host-only and same-site lax (so a link from elsewhere stays signed in), with their own names", () => {
    const cookie = adminCookie("t");
    expect(cookie).toMatchObject({ name: ADMIN_COOKIE, httpOnly: true, sameSite: "lax", path: "/" });
    expect(cookie).not.toHaveProperty("domain");
    expect(cookie.name).not.toBe("fowlex_session");
    expect(pendingCookie("t")).toMatchObject({ name: "fowlex_admin_pending", maxAge: 600 });
    expect(clearedAdminCookie).toMatchObject({ value: "", maxAge: 0 });
    // Eight hours, or 30 days when remembered.
    expect(cookie.maxAge).toBe(8 * 3600);
    expect(adminCookie("t", true).maxAge).toBe(30 * 86_400);
  });
});

describe("isAdminHost", () => {
  it("knows the console's host, with or without a port", () => {
    expect(isAdminHost("admin.fowlex.com")).toBe(true);
    expect(isAdminHost("ADMIN.fowlex.com")).toBe(true);
    expect(isAdminHost("admin.localhost:3000")).toBe(true);
    for (const other of ["app.fowlex.com", "fowlex.com", "localhost:3000", "administrator.fowlex.com", "", null])
      expect(isAdminHost(other)).toBe(false);
  });
});

describe("keys", () => {
  it("need JWT_SECRET", async () => {
    const saved = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    await expect(session()).rejects.toThrow(/JWT_SECRET/);
    process.env.JWT_SECRET = saved;
  });
});
