import type { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH as rename } from "./me/account/route";
import { DELETE as removeApp, POST as startApp } from "./me/authenticator/route";
import { POST as confirmApp } from "./me/authenticator/confirm/route";
import { POST as changePassword } from "./me/password/route";
import { POST as newCodes } from "./me/recovery-codes/route";
import { POST as resetPassword } from "./staff/[id]/password/route";
import { POST as passwordStep } from "./sign-in/route";
import { getAdmin } from "@/lib/admin/guard";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { base32Decode, hotp, stepAt } from "@/lib/admin/totp";
import { AdminAuditModel } from "@/models/admin-audit";
import { PasskeyModel } from "@/models/passkey";
import { PlatformUserModel } from "@/models/platform-user";
import { ADMIN_PASSWORD, makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const ORIGIN = "https://admin.fowlex.com";
const req = (method: string, body?: unknown) =>
  new Request(`${ORIGIN}/x`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const signedInAs = async (user: { id: string; sessionVersion: number }) => {
  const token = await signAdminSession({
    adminId: user.id,
    sessionVersion: user.sessionVersion,
    authTime: Math.floor(Date.now() / 1000),
  });
  jar.set(ADMIN_COOKIE, token);
  return token;
};
function keep(response: Response) {
  const raw = response.headers.getSetCookie().find((c) => c.startsWith(`${ADMIN_COOKIE}=`));
  if (raw) jar.set(ADMIN_COOKIE, raw.split(";")[0].split("=")[1]);
  return response;
}
const passkey = (ownerId: Types.ObjectId) =>
  PasskeyModel.create({
    ownerType: "platform",
    ownerId,
    credentialId: `k-${String(ownerId)}`,
    publicKey: Buffer.from("x"),
    name: "Phone",
    rpId: "admin.fowlex.com",
  });

describe("a staff member's own account", () => {
  it("changes the name", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    expect(await json(await rename(req("PATCH", { name: " Ada  Obi-Eze " })))).toEqual({ name: "Ada Obi-Eze" });
    expect((await rename(req("PATCH", { name: "A" }))).status).toBe(400);
  });

  it("changes the password with the current one, 12+ characters, and ends every other session", async () => {
    const ada = await makePlatformUser();
    const elsewhere = await signedInAs(ada);
    await signedInAs(ada);
    expect((await changePassword(req("POST", { current: "wrong", next: "a-brand-new-staff-pass" }))).status).toBe(401);
    expect((await changePassword(req("POST", { current: ADMIN_PASSWORD, next: "too-short" }))).status).toBe(400);
    expect((await changePassword(req("POST", { current: ADMIN_PASSWORD, next: ADMIN_PASSWORD }))).status).toBe(400);
    keep(await changePassword(req("POST", { current: ADMIN_PASSWORD, next: "a-brand-new-staff-pass" })));
    expect((await getAdmin())?.id).toBe(ada.id);
    jar.set(ADMIN_COOKIE, elsewhere);
    expect(await getAdmin()).toBeNull();
    expect(await AdminAuditModel.exists({ action: "password_changed" })).toBeTruthy();
    const signIn = (password: string) =>
      passwordStep(
        new Request(`${ORIGIN}/api/sign-in`, { method: "POST", body: JSON.stringify({ email: ada.email, password }) }),
      );
    expect((await signIn(ADMIN_PASSWORD)).status).toBe(401);
    expect((await signIn("a-brand-new-staff-pass")).status).toBe(200);
  });

  it("makes new recovery codes with the password", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    expect((await newCodes(req("POST", { password: "wrong" }))).status).toBe(401);
    const { recoveryCodes } = await json(await newCodes(req("POST", { password: ADMIN_PASSWORD })));
    expect(recoveryCodes).toHaveLength(10);
    const user = await PlatformUserModel.findById(ada.id).select("+recoveryCodeHashes").lean();
    expect(user!.recoveryCodeHashes).toHaveLength(10);
  });

  it("adds an authenticator app beside a passkey, and removes it only while a passkey stays", async () => {
    const ada = await makePlatformUser({ enrolled: false });
    await passkey(ada._id);
    await signedInAs(ada);
    const { secret } = await json(await startApp());
    expect((await confirmApp(req("POST", { code: "000000" }))).status).toBe(400);
    const code = hotp(base32Decode(secret), stepAt(Date.now()));
    expect((await confirmApp(req("POST", { code }))).status).toBe(204);
    expect((await startApp()).status).toBe(409);
    expect((await PlatformUserModel.findById(ada.id).lean())!.totpEnabledAt).toBeInstanceOf(Date);
    expect((await removeApp(req("DELETE", { password: ADMIN_PASSWORD }))).status).toBe(204);

    // With only the app, it can't go.
    const bo = await makePlatformUser({ email: "bo@fowlex.com" });
    await signedInAs(bo);
    const last = await removeApp(req("DELETE", { password: ADMIN_PASSWORD }));
    expect(last.status).toBe(409);
    expect((await json(last)).error.code).toBe("last_method");
  });
});

describe("a super admin gives a colleague a new password", () => {
  it("needs a reason, is audited, and the old password stops working at once", async () => {
    const ada = await makePlatformUser();
    const bo = await makePlatformUser({ email: "bo@fowlex.com", role: "support" });
    await passkey(bo._id);
    await signedInAs(ada);
    const ctx = { params: Promise.resolve({ id: bo.id }) };
    expect((await resetPassword(req("POST", {}), ctx)).status).toBe(400);
    const done = await resetPassword(req("POST", { reason: "Forgot it after leave" }), ctx);
    expect(done.status).toBe(200);
    const { password } = await json(done);
    expect(password).toMatch(/^\S{16}$/);

    const audit = await AdminAuditModel.findOne({ action: "staff.manage", kind: "reset_password" }).lean();
    expect(audit).toMatchObject({ reason: "Forgot it after leave", target: { type: "staff", id: bo.id } });
    expect(JSON.stringify(audit)).not.toContain(password);
    const after = await PlatformUserModel.findById(bo.id).lean();
    expect(after).toMatchObject({ mustChangePassword: true, totpEnabledAt: null, sessionVersion: 1 });
    expect(await PasskeyModel.countDocuments({ ownerId: bo._id })).toBe(0);

    const signIn = (pw: string) =>
      passwordStep(
        new Request(`${ORIGIN}/api/sign-in`, {
          method: "POST",
          body: JSON.stringify({ email: bo.email, password: pw }),
        }),
      );
    expect((await signIn(ADMIN_PASSWORD)).status).toBe(401);
    expect(await json(await signIn(password))).toMatchObject({ next: "enrol" });
  });

  it("isn't for yourself, nor for a role without staff.manage", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    expect(
      (
        await resetPassword(req("POST", { reason: "Forgot it after leave" }), {
          params: Promise.resolve({ id: ada.id }),
        })
      ).status,
    ).toBe(409);
    const sam = await makePlatformUser({ email: "sam@fowlex.com", role: "sales" });
    await signedInAs(sam);
    expect(
      (
        await resetPassword(req("POST", { reason: "Forgot it after leave" }), {
          params: Promise.resolve({ id: ada.id }),
        })
      ).status,
    ).toBe(403);
  });
});
