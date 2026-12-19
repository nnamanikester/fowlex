import { beforeEach, describe, expect, it } from "vitest";

import { decryptSecret } from "./secrets";
import {
  ADMIN_LOCK_AFTER,
  checkAdminCode,
  checkAdminPassword,
  confirmEnrolment,
  createPlatformUser,
  resetPlatformPassword,
  startEnrolment,
} from "./service";
import type { PendingClaims } from "./session";
import { base32Decode, hotp, stepAt } from "./totp";
import { verifyPassword } from "@/lib/auth/hash";
import { PlatformUserModel } from "@/models/platform-user";
import { ADMIN_PASSWORD, codeAt, makePlatformUser, TEST_RECOVERY, ensureTotpKey } from "@/test/admin";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(ensureTotpKey);

const NOW = new Date("2026-12-14T09:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const pendingFor = (user: { _id: unknown; sessionVersion: number }, stage: PendingClaims["stage"]): PendingClaims => ({
  adminId: String(user._id),
  sessionVersion: user.sessionVersion,
  stage,
});
const fresh = (id: unknown) => PlatformUserModel.findById(id).select("+passwordHash +recoveryCodeHashes +totpSecret");

describe("the password step", () => {
  it("sends someone with an authenticator to their code, and never straight in", async () => {
    const user = await makePlatformUser();
    const result = await checkAdminPassword(" ADA@fowlex.com ", ADMIN_PASSWORD, NOW);
    expect(result).toMatchObject({ ok: true, stage: "code" });
    expect(result.ok && String(result.user._id)).toBe(String(user._id));
    // Not signed in yet: that takes the code.
    expect((await fresh(user._id))!.lastLoginAt).toBeNull();
  });

  it("sends someone without one to set it up", async () => {
    await makePlatformUser({ enrolled: false });
    expect(await checkAdminPassword("ada@fowlex.com", ADMIN_PASSWORD, NOW)).toMatchObject({ ok: true, stage: "enrol" });
  });

  it("gives the same answer for a wrong email and a wrong password", async () => {
    await makePlatformUser();
    expect(await checkAdminPassword("nobody@fowlex.com", ADMIN_PASSWORD, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await checkAdminPassword("ada@fowlex.com", "wrong", NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("says turned off only to someone who knew the password", async () => {
    await makePlatformUser({ status: "disabled" });
    expect(await checkAdminPassword("ada@fowlex.com", "wrong", NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(await checkAdminPassword("ada@fowlex.com", ADMIN_PASSWORD, NOW)).toEqual({ ok: false, reason: "disabled" });
  });

  it("locks after five wrong passwords, for fifteen minutes, even with the right one", async () => {
    await makePlatformUser();
    for (let i = 1; i < ADMIN_LOCK_AFTER; i++)
      expect(await checkAdminPassword("ada@fowlex.com", "wrong", NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(await checkAdminPassword("ada@fowlex.com", "wrong", NOW)).toEqual({
      ok: false,
      reason: "locked",
      minutes: 15,
    });
    expect(await checkAdminPassword("ada@fowlex.com", ADMIN_PASSWORD, later(14))).toEqual({
      ok: false,
      reason: "locked",
      minutes: 1,
    });
    expect(await checkAdminPassword("ada@fowlex.com", ADMIN_PASSWORD, later(16))).toMatchObject({ ok: true });
  });
});

describe("the code step", () => {
  it("signs in with the code showing now, and clears the count of wrong tries", async () => {
    const user = await makePlatformUser();
    await checkAdminPassword("ada@fowlex.com", "wrong", NOW);
    const result = await checkAdminCode(pendingFor(user, "code"), { code: codeAt(NOW) }, NOW);
    expect(result).toMatchObject({ ok: true, recoveryCodesLeft: null });
    const after = (await fresh(user._id))!;
    expect(after).toMatchObject({ failedLogins: 0, totpLastStep: stepAt(NOW) });
    expect(after.lastLoginAt).toEqual(NOW);
  });

  it("takes the code from the step before or after, not two away", async () => {
    const user = await makePlatformUser();
    expect(await checkAdminCode(pendingFor(user, "code"), { code: codeAt(NOW, -2) }, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await checkAdminCode(pendingFor(user, "code"), { code: codeAt(NOW, 1) }, NOW)).toMatchObject({ ok: true });
  });

  it("refuses a code already used, even in the next 30 seconds", async () => {
    const user = await makePlatformUser();
    const code = codeAt(NOW);
    expect(await checkAdminCode(pendingFor(user, "code"), { code }, NOW)).toMatchObject({ ok: true });
    expect(await checkAdminCode(pendingFor(user, "code"), { code }, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(await checkAdminCode(pendingFor(user, "code"), { code }, later(0.5))).toEqual({
      ok: false,
      reason: "invalid",
    });
    // The next code is fine.
    expect(await checkAdminCode(pendingFor(user, "code"), { code: codeAt(later(1)) }, later(1))).toMatchObject({
      ok: true,
    });
  });

  it("lets the same code sent twice at once work only once", async () => {
    const user = await makePlatformUser();
    const results = await Promise.all(
      [1, 2, 3].map(() => checkAdminCode(pendingFor(user, "code"), { code: codeAt(NOW) }, NOW)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("counts wrong codes towards the lock, with wrong passwords", async () => {
    const user = await makePlatformUser();
    await checkAdminPassword("ada@fowlex.com", "wrong", NOW);
    await checkAdminPassword("ada@fowlex.com", "wrong", NOW);
    // A right password doesn't reset the count: knowing it buys no extra guesses at the code.
    expect(await checkAdminPassword("ada@fowlex.com", ADMIN_PASSWORD, NOW)).toMatchObject({ ok: true });
    await checkAdminCode(pendingFor(user, "code"), { code: "000000" }, NOW);
    await checkAdminCode(pendingFor(user, "code"), { code: "not a code" }, NOW);
    expect(await checkAdminCode(pendingFor(user, "code"), { code: "111111" }, NOW)).toEqual({
      ok: false,
      reason: "locked",
      minutes: 15,
    });
    expect(await checkAdminCode(pendingFor(user, "code"), { code: codeAt(NOW) }, NOW)).toMatchObject({
      reason: "locked",
    });
  });

  it("takes each recovery code once", async () => {
    const user = await makePlatformUser();
    const [first] = TEST_RECOVERY;
    expect(await checkAdminCode(pendingFor(user, "code"), { recoveryCode: first.toUpperCase() }, NOW)).toMatchObject({
      ok: true,
      recoveryCodesLeft: 1,
    });
    expect(await checkAdminCode(pendingFor(user, "code"), { recoveryCode: first }, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await checkAdminCode(pendingFor(user, "code"), { recoveryCode: "nonsense" }, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect((await fresh(user._id))!.recoveryCodeHashes).toHaveLength(1);
  });

  it("starts again when the person changed since the password (turned off, reset, not enrolled)", async () => {
    const user = await makePlatformUser();
    const stale = { ...pendingFor(user, "code"), sessionVersion: 1 };
    expect(await checkAdminCode(stale, { code: codeAt(NOW) }, NOW)).toEqual({ ok: false, reason: "start-again" });
    expect(await checkAdminCode(pendingFor(user, "enrol"), { code: codeAt(NOW) }, NOW)).toEqual({
      ok: false,
      reason: "start-again",
    });
    await PlatformUserModel.updateOne({ _id: user._id }, { status: "disabled" });
    expect(await checkAdminCode(pendingFor(user, "code"), { code: codeAt(NOW) }, NOW)).toEqual({
      ok: false,
      reason: "start-again",
    });
    const unenrolled = await makePlatformUser({ email: "bo@fowlex.com", enrolled: false });
    expect(await checkAdminCode(pendingFor(unenrolled, "code"), { code: "123456" }, NOW)).toEqual({
      ok: false,
      reason: "start-again",
    });
  });
});

describe("enrolling an authenticator", () => {
  async function enrol(fields: Parameters<typeof makePlatformUser>[0] = {}) {
    const user = await makePlatformUser({ enrolled: false, ...fields });
    const started = await startEnrolment(pendingFor(user, "enrol"), NOW);
    if ("ok" in started) throw new Error("didn't start");
    const code = hotp(base32Decode(started.secret), stepAt(NOW));
    return { user, started, code };
  }

  it("keeps the new secret encrypted, and offers it as a QR link and as text", async () => {
    const { user, started } = await enrol();
    expect(started).toMatchObject({ email: "ada@fowlex.com", mustChangePassword: false });
    expect(started.uri).toContain(`secret=${started.secret}`);
    expect(started.uri).toContain("issuer=Fowlex+Admin");
    const stored = (await fresh(user._id))!;
    expect(stored.totpSecret).not.toContain(started.secret);
    expect(decryptSecret(stored.totpSecret!)).toBe(started.secret);
    expect(stored.totpEnabledAt).toBeNull();
  });

  it("turns it on with a code from it, and hands out ten recovery codes once", async () => {
    const { user, code } = await enrol();
    const result = await confirmEnrolment(pendingFor(user, "enrol"), { code }, NOW);
    expect(result.ok).toBe(true);
    const codes = result.ok ? result.recoveryCodes : [];
    expect(codes).toHaveLength(10);
    const after = (await fresh(user._id))!;
    expect(after.totpEnabledAt).toEqual(NOW);
    expect(after.totpLastStep).toBe(stepAt(NOW));
    expect(after.recoveryCodeHashes).toHaveLength(10);
    expect(after.recoveryCodeHashes).not.toContain(codes[0]);
    // The code used to enrol can't sign in again.
    expect(await checkAdminCode(pendingFor(user, "code"), { code }, NOW)).toEqual({ ok: false, reason: "invalid" });
    // A recovery code from the list works.
    expect(await checkAdminCode(pendingFor(user, "code"), { recoveryCode: codes[3] }, NOW)).toMatchObject({ ok: true });
  });

  it("refuses a wrong code, counting it", async () => {
    const { user } = await enrol();
    expect(await confirmEnrolment(pendingFor(user, "enrol"), { code: "000000" }, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect((await fresh(user._id))!.failedLogins).toBe(1);
  });

  it("asks for a new password after a one-time one", async () => {
    const { user, code } = await enrol({ mustChangePassword: true });
    const pending = pendingFor(user, "enrol");
    expect(await confirmEnrolment(pending, { code }, NOW)).toEqual({ ok: false, reason: "weak-password" });
    expect(await confirmEnrolment(pending, { code, password: "too-short" }, NOW)).toEqual({
      ok: false,
      reason: "weak-password",
    });
    expect(await confirmEnrolment(pending, { code, password: ADMIN_PASSWORD }, NOW)).toEqual({
      ok: false,
      reason: "same-password",
    });
    expect(await confirmEnrolment(pending, { code, password: "my-own-new-password" }, NOW)).toMatchObject({ ok: true });
    const after = (await fresh(user._id))!;
    expect(after.mustChangePassword).toBe(false);
    expect(await verifyPassword("my-own-new-password", after.passwordHash)).toBe(true);
  });

  it("offers the same secret for ten minutes (a reload, two tabs), then a new one", async () => {
    const { user, started, code } = await enrol();
    const again = await startEnrolment(pendingFor(user, "enrol"), later(9));
    expect(again).toMatchObject({ secret: started.secret });
    const fresher = await startEnrolment(pendingFor(user, "enrol"), later(11));
    if ("ok" in fresher) throw new Error("didn't start");
    expect(fresher.secret).not.toBe(started.secret);
    const newCode = hotp(base32Decode(fresher.secret), stepAt(later(11)));
    // The first secret's code no longer works; the new one's does.
    if (code !== newCode)
      expect(await confirmEnrolment(pendingFor(user, "enrol"), { code }, later(11))).toMatchObject({ ok: false });
    expect(await confirmEnrolment(pendingFor(user, "enrol"), { code: newCode }, later(11))).toMatchObject({ ok: true });
    // Enrolled now: neither step is open any more.
    expect(await startEnrolment(pendingFor(user, "enrol"), later(11))).toEqual({ ok: false, reason: "start-again" });
    expect(await confirmEnrolment(pendingFor(user, "enrol"), { code: newCode }, later(11))).toEqual({
      ok: false,
      reason: "start-again",
    });
  });

  it("gives two starts at once the same secret", async () => {
    const user = await makePlatformUser({ enrolled: false });
    const both = await Promise.all([1, 2, 3].map(() => startEnrolment(pendingFor(user, "enrol"), NOW)));
    const secrets = new Set(both.map((b) => ("secret" in b ? b.secret : null)));
    expect(secrets.size).toBe(1);
    const [secret] = [...secrets];
    expect(decryptSecret((await fresh(user._id))!.totpSecret!)).toBe(secret);
  });

  it("isn't open from the code step, or to someone locked out", async () => {
    const user = await makePlatformUser({ enrolled: false });
    expect(await startEnrolment(pendingFor(user, "code"), NOW)).toEqual({ ok: false, reason: "start-again" });
    expect(await confirmEnrolment(pendingFor(user, "enrol"), { code: "123456" }, NOW)).toEqual({
      ok: false,
      reason: "start-again",
    });
    await PlatformUserModel.updateOne({ _id: user._id }, { lockedUntil: later(5) });
    expect(await startEnrolment(pendingFor(user, "enrol"), NOW)).toMatchObject({ reason: "locked", minutes: 5 });
  });
});

describe("createPlatformUser", () => {
  it("makes a member with a one-time password to change, and refuses a taken email", async () => {
    const made = await createPlatformUser({ email: " Bo@Fowlex.com ", name: " Bo ", role: "support" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.password).toHaveLength(16);
    expect(made.user).toMatchObject({ email: "bo@fowlex.com", name: "Bo", role: "support", mustChangePassword: true });
    expect(await checkAdminPassword("bo@fowlex.com", made.password, NOW)).toMatchObject({ ok: true, stage: "enrol" });
    expect(await createPlatformUser({ email: "bo@fowlex.com", name: "Bo", role: "support" })).toEqual({
      ok: false,
      reason: "taken",
    });
  });
});

describe("resetPlatformPassword", () => {
  it("gives a new one-time password, ends sessions, lifts a lock and starts the authenticator again", async () => {
    const user = await makePlatformUser();
    await PlatformUserModel.updateOne({ _id: user._id }, { lockedUntil: later(10), failedLogins: 3 });
    const reset = await resetPlatformPassword(" ADA@fowlex.com ");
    expect(reset.ok).toBe(true);
    if (!reset.ok) return;
    expect(reset.password).toHaveLength(16);
    const after = await fresh(user._id);
    expect(after).toMatchObject({ mustChangePassword: true, failedLogins: 0, lockedUntil: null });
    expect(after!.sessionVersion).toBe(user.sessionVersion + 1);
    expect(after).toMatchObject({ totpEnabledAt: null, totpSecret: null, recoveryCodeHashes: [] });
    expect(await checkAdminPassword("ada@fowlex.com", ADMIN_PASSWORD, NOW)).toEqual({ ok: false, reason: "invalid" });
    // A first sign-in again: a new authenticator, which also asks for a password of their own.
    expect(await checkAdminPassword("ada@fowlex.com", reset.password, NOW)).toMatchObject({ ok: true, stage: "enrol" });
  });

  it("says when nobody on the staff has that email", async () => {
    expect(await resetPlatformPassword("nobody@fowlex.com")).toEqual({ ok: false, reason: "not_found" });
  });
});
