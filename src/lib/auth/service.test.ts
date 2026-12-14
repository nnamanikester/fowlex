import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";

import { verifyAccount, verifySession, signAccount, signSession } from "./jwt";
import { LOCK_AFTER, login, requestPasswordReset, resetPassword } from "./service";
import { outbox } from "@/lib/email";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { AuditLogModel } from "@/models/audit-log";
import { PasswordResetModel } from "@/models/password-reset";
import { UserModel } from "@/models/user";
import { actor, makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";

const { farmId } = actor();
const other = actor();
const PASSWORD = "lagos-broilers-2026";

async function makeUser(overrides: Record<string, unknown> = {}) {
  return makeMember({
    farmId,
    email: "ada@fowlex.com",
    name: "Ada Obi",
    role: "owner",
    password: PASSWORD,
    ...overrides,
  });
}
const account = () => AccountModel.findOne({ email: "ada@fowlex.com" }).lean();

describe("login", () => {
  it("signs in with the right email (any case) and password", async () => {
    await makeUser();
    const result = await login("  ADA@fowlex.com ", PASSWORD);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.account.lastLoginAt).toBeInstanceOf(Date);
  });

  it("gives the same answer for a wrong email and a wrong password", async () => {
    await makeUser();
    expect(await login("nobody@fowlex.com", PASSWORD)).toEqual({ ok: false, reason: "invalid" });
    expect(await login("ada@fowlex.com", "wrong-password")).toEqual({ ok: false, reason: "invalid" });
  });

  it("never signs in someone who has no password yet", async () => {
    await makeUser({ password: undefined });
    expect(await login("ada@fowlex.com", "fowlex-decoy-password")).toEqual({ ok: false, reason: "invalid" });
  });

  it(`locks the account, in every business, for a while after ${LOCK_AFTER} wrong passwords`, async () => {
    const first = await makeUser();
    const second = await makeUser({ farmId: other.farmId, role: "staff" });
    const now = new Date("2026-11-26T10:00:00Z");
    for (let i = 0; i < LOCK_AFTER; i++) await login("ada@fowlex.com", "wrong", now);
    // Even the right password waits.
    expect(await login("ada@fowlex.com", PASSWORD, now)).toEqual({ ok: false, reason: "locked", minutes: 15 });
    // A lock pauses signing in; it doesn't sign anyone out.
    expect((await account())!.sessionVersion).toBe(0);
    // Each business's log shows the tries on its person.
    for (const member of [first, second]) {
      const events = await AuditLogModel.find({ businessId: member.businessId, docId: member._id }).lean();
      expect(events.map((e) => e.event)).toContain("sign_in_locked");
    }
    const later = new Date(now.getTime() + 16 * 60_000);
    expect((await login("ada@fowlex.com", PASSWORD, later)).ok).toBe(true);
  });

  it("tells someone with the right password that they're turned off everywhere", async () => {
    await makeUser({ status: "disabled" });
    expect(await login("ada@fowlex.com", PASSWORD)).toEqual({ ok: false, reason: "disabled" });
    expect(await login("ada@fowlex.com", "wrong")).toEqual({ ok: false, reason: "invalid" });
  });

  it("signs in while any one business still has them, and never with the account turned off", async () => {
    await makeUser({ status: "disabled" });
    await makeUser({ farmId: other.farmId, role: "staff" });
    expect((await login("ada@fowlex.com", PASSWORD)).ok).toBe(true);
    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { status: "disabled" });
    expect(await login("ada@fowlex.com", PASSWORD)).toEqual({ ok: false, reason: "disabled" });
  });
});

describe("password reset", () => {
  const linkFor = (to: string) => {
    const mail = outbox().findLast((m) => m.to === to);
    return new URL(mail!.text.match(/https?:\/\/\S+/)![0]).searchParams.get("token")!;
  };

  it("emails a single-use link that sets a new password and ends sessions in every business", async () => {
    const first = await makeUser();
    const second = await makeUser({ farmId: other.farmId, role: "staff" });
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com");
    const token = linkFor("ada@fowlex.com");

    // Only the hash is stored.
    expect(await PasswordResetModel.countDocuments({ tokenHash: token })).toBe(0);

    const result = await resetPassword(token, "a-brand-new-password");
    expect(result.ok).toBe(true);
    expect((await login("ada@fowlex.com", "a-brand-new-password")).ok).toBe(true);
    // The account's version moves on: every session it has, in both businesses, ends.
    expect((await account())!.sessionVersion).toBe(1);
    for (const member of [first, second]) {
      const events = await AuditLogModel.find({ businessId: member.businessId, docId: member._id }).lean();
      expect(events.map((e) => e.event)).toEqual(
        expect.arrayContaining(["password_reset_requested", "password_reset"]),
      );
    }
    expect(await UserModel.countDocuments({ accountId: first.accountId }).setOptions(ALL_BUSINESSES)).toBe(2);

    expect(await resetPassword(token, "another-password-here")).toEqual({ ok: false, reason: "invalid-link" });
  });

  it("refuses an expired link, and a newer link replaces an older one", async () => {
    await makeUser();
    const t0 = new Date("2026-11-26T10:00:00Z");
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com", t0);
    const first = linkFor("ada@fowlex.com");
    expect(await resetPassword(first, "a-brand-new-password", new Date(t0.getTime() + 61 * 60_000))).toEqual({
      ok: false,
      reason: "invalid-link",
    });

    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com", t0);
    const older = linkFor("ada@fowlex.com");
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com", t0);
    expect(await resetPassword(older, "a-brand-new-password", t0)).toEqual({ ok: false, reason: "invalid-link" });
  });

  it("refuses a link for an account turned off since", async () => {
    await makeUser();
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com");
    const token = linkFor("ada@fowlex.com");
    await AccountModel.updateOne({ email: "ada@fowlex.com" }, { status: "disabled" });
    expect(await resetPassword(token, "a-brand-new-password")).toEqual({ ok: false, reason: "invalid-link" });
  });

  it("sends nothing for an unknown email or someone in no business, and refuses a short password", async () => {
    const sent = outbox().length;
    await requestPasswordReset("nobody@fowlex.com", "https://app.fowlex.com");
    await makeUser({ status: "disabled" });
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com");
    expect(outbox().length).toBe(sent);
    await UserModel.updateMany({ email: "ada@fowlex.com" }, { status: "active" }).setOptions(ALL_BUSINESSES);
    await requestPasswordReset("ada@fowlex.com", "https://app.fowlex.com");
    expect(await resetPassword(linkFor("ada@fowlex.com"), "short")).toEqual({ ok: false, reason: "weak-password" });
  });
});

describe("account name", () => {
  it("is copied onto every membership when it changes", async () => {
    await makeUser();
    await makeUser({ farmId: other.farmId, role: "staff" });
    const doc = (await AccountModel.findOne({ email: "ada@fowlex.com" }))!;
    doc.name = "Ada Obi-Bello";
    await doc.save();
    const names = await UserModel.find({ accountId: doc._id }).setOptions(ALL_BUSINESSES).lean();
    expect(names.map((m) => m.name)).toEqual(["Ada Obi-Bello", "Ada Obi-Bello"]);
  });
});

describe("session token", () => {
  it("round-trips the membership, account and both versions, and rejects tampering", async () => {
    const claims = { userId: "u1", accountId: "a1", sessionVersion: 3, memberVersion: 2, role: "manager" as const };
    const token = await signSession(claims);
    expect(await verifySession(token)).toEqual(claims);
    const [h, p, s] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "u1", sv: 3, role: "owner" })).toString("base64url");
    expect(await verifySession(`${h}.${forged}.${s}`)).toBeNull();
    expect(await verifySession(`${h}.${p}.`)).toBeNull();
    expect(await verifySession(undefined)).toBeNull();
  });

  it("reads a session made before accounts: the membership's version is the old one", async () => {
    const key = new TextEncoder().encode(process.env.JWT_SECRET);
    const old = await new SignJWT({ sv: 4, role: "staff" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("u1")
      .setExpirationTime("1d")
      .sign(key);
    expect(await verifySession(old)).toEqual({ userId: "u1", sessionVersion: 4, memberVersion: 4, role: "staff" });
  });

  it("keeps an account token (choosing a business) and a session apart", async () => {
    const choosing = await signAccount({ accountId: "a1", sessionVersion: 2 });
    expect(await verifyAccount(choosing)).toEqual({ accountId: "a1", sessionVersion: 2 });
    // It opens nothing as a session, and a session isn't one.
    expect(await verifySession(choosing)).toBeNull();
    const session = await signSession({ userId: "u1", sessionVersion: 0, memberVersion: 0, role: "owner" });
    expect(await verifyAccount(session)).toBeNull();
    expect(await verifyAccount(undefined)).toBeNull();
    expect(await verifyAccount("a.b.c")).toBeNull();
  });
});

describe("JWT_SECRET", () => {
  it("must be set and long enough to sign; without it no token verifies", async () => {
    const secret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "too-short";
    await expect(signSession({ userId: "u", sessionVersion: 0, memberVersion: 0, role: "staff" })).rejects.toThrow(
      "JWT_SECRET",
    );
    expect(await verifySession("a.b.c")).toBeNull();
    process.env.JWT_SECRET = secret;
  });
});
