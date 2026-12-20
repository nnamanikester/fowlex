import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as resetPerson } from "./businesses/[id]/people/[userId]/two-step/route";
import { DELETE as removeMine, PATCH as renameMine } from "./me/passkeys/[id]/route";
import { GET as mine, POST as addMine } from "./me/passkeys/route";
import { POST as mineOptions } from "./me/passkeys/options/route";
import { POST as passkeyOptions } from "./sign-in/passkey/options/route";
import { POST as passkeyStep } from "./sign-in/passkey/route";
import { POST as password } from "./sign-in/route";
import { getAdmin } from "@/lib/admin/guard";
import { ADMIN_COOKIE, ADMIN_PENDING_COOKIE, signAdminSession } from "@/lib/admin/session";
import { businessProfile } from "@/lib/admin/business-profile";
import { AccountModel } from "@/models/account";
import { AdminAuditModel } from "@/models/admin-audit";
import { PasskeyModel } from "@/models/passkey";
import { PlatformUserModel } from "@/models/platform-user";
import { makeMember } from "@/test/actors";
import { ADMIN_PASSWORD, makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";
import { SoftPasskey } from "@/test/webauthn";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const ORIGIN = "https://admin.fowlex.com";
const req = (method: string, path: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = <T>(value: T) => ({ params: Promise.resolve(value) });
const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
function keep(response: Response) {
  for (const raw of response.headers.getSetCookie()) {
    const [pair] = raw.split(";");
    const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response;
}
async function signedInAs(user: { id: string; sessionVersion: number }) {
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}
/** Adds a passkey for whoever is signed in to the console. */
async function addPasskey(device = new SoftPasskey(), name = "Ada's MacBook") {
  const options = await json(await mineOptions(req("POST", "/api/me/passkeys/options")));
  const response = await addMine(
    req("POST", "/api/me/passkeys", { response: device.register(options as never, { origin: ORIGIN }), name }),
  );
  expect(response.status).toBe(201);
  return { device, id: (await json(response)).passkey.id as string };
}

describe("signing in to the console with a passkey", () => {
  it("a staff member signs in with a passkey and no code", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    const { device } = await addPasskey();
    jar.clear();
    expect(await getAdmin()).toBeNull();

    const options = await json(
      await passkeyOptions(req("POST", "/api/sign-in/passkey/options", { purpose: "sign-in" })),
    );
    expect(options.rpId).toBe("admin.fowlex.com");
    const done = keep(
      await passkeyStep(
        req("POST", "/api/sign-in/passkey", {
          purpose: "sign-in",
          response: device.authenticate(options as never, { origin: ORIGIN }),
        }),
      ),
    );
    expect(done.status).toBe(200);
    expect(jar.has(ADMIN_COOKIE)).toBe(true);
    expect((await getAdmin())?.id).toBe(ada.id);
    expect(await AdminAuditModel.exists({ action: "sign_in", kind: "passkey" })).toBeTruthy();
  });

  it("stands in for the code after the password, and someone with only a passkey goes to that step", async () => {
    const ada = await makePlatformUser({ enrolled: false });
    const device = new SoftPasskey();
    // A passkey made at first sign-in, instead of an authenticator app.
    expect(
      await json(keep(await password(req("POST", "/api/sign-in", { email: ada.email, password: ADMIN_PASSWORD })))),
    ).toMatchObject({
      next: "enrol",
    });
    const reg = await json(await passkeyOptions(req("POST", "/x", { purpose: "enrol" })));
    const enrolled = keep(
      await passkeyStep(
        req("POST", "/x", {
          purpose: "enrol",
          name: "Ada's phone",
          response: device.register(reg as never, { origin: ORIGIN }),
        }),
      ),
    );
    expect(enrolled.status).toBe(200);
    expect((await json(enrolled)).recoveryCodes).toHaveLength(10);
    expect((await getAdmin())?.id).toBe(ada.id);
    jar.clear();

    const first = await json(
      keep(await password(req("POST", "/api/sign-in", { email: ada.email, password: ADMIN_PASSWORD }))),
    );
    expect(first).toEqual({ next: "code", methods: { code: false, passkey: true } });
    const options = await json(await passkeyOptions(req("POST", "/x", { purpose: "two-step" })));
    expect(options.allowCredentials).toHaveLength(1);
    const done = keep(
      await passkeyStep(
        req("POST", "/x", { purpose: "two-step", response: device.authenticate(options as never, { origin: ORIGIN }) }),
      ),
    );
    expect(done.status).toBe(200);
    expect(jar.has(ADMIN_PENDING_COOKIE)).toBe(false);
    expect((await getAdmin())?.id).toBe(ada.id);
  });

  it("asks a new password with a passkey after a one-time one", async () => {
    const bo = await makePlatformUser({ email: "bo@fowlex.com", enrolled: false, mustChangePassword: true });
    keep(await password(req("POST", "/api/sign-in", { email: bo.email, password: ADMIN_PASSWORD })));
    const device = new SoftPasskey();
    const reg = await json(await passkeyOptions(req("POST", "/x", { purpose: "enrol" })));
    const short = await passkeyStep(
      req("POST", "/x", {
        purpose: "enrol",
        password: "short",
        response: device.register(reg as never, { origin: ORIGIN }),
      }),
    );
    expect(short.status).toBe(400);
    const same = await passkeyStep(req("POST", "/x", { purpose: "enrol", password: ADMIN_PASSWORD, response: {} }));
    expect((await json(same)).error.code).toBe("same_password");
    const reg2 = await json(await passkeyOptions(req("POST", "/x", { purpose: "enrol" })));
    const ok = await passkeyStep(
      req("POST", "/x", {
        purpose: "enrol",
        password: "a-brand-new-password",
        response: device.register(reg2 as never, { origin: ORIGIN }),
      }),
    );
    expect(ok.status).toBe(200);
    expect((await PlatformUserModel.findById(bo.id).lean())?.mustChangePassword).toBe(false);
  });

  it("refuses a bad passkey at enrolment, and steps that need a password first", async () => {
    await makePlatformUser({ enrolled: false });
    expect((await passkeyOptions(req("POST", "/x", { purpose: "enrol" }))).status).toBe(401);
    expect((await passkeyStep(req("POST", "/x", { purpose: "enrol", response: {} }))).status).toBe(401);
    expect((await passkeyOptions(req("POST", "/x", { purpose: "two-step" }))).status).toBe(401);
    expect((await passkeyStep(req("POST", "/x", { purpose: "two-step", response: {} }))).status).toBe(401);
    keep(await password(req("POST", "/api/sign-in", { email: "ada@fowlex.com", password: ADMIN_PASSWORD })));
    const bad = await passkeyStep(
      req("POST", "/x", { purpose: "enrol", response: { response: { clientDataJSON: "x" } } }),
    );
    expect(bad.status).toBe(401);
  });

  it("refuses an app passkey, a copied one (logged), and one that's another person's", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    const { device } = await addPasskey();
    const bo = await makePlatformUser({ email: "bo@fowlex.com" });
    jar.clear();
    const anyone = async () => json(await passkeyOptions(req("POST", "/x", { purpose: "sign-in" })));
    const step = (response: unknown, purpose = "sign-in") => passkeyStep(req("POST", "/x", { purpose, response }));

    // Made on the app's host: no good here.
    expect(
      (await step(device.authenticate((await anyone()) as never, { origin: "https://app.fowlex.com" }))).status,
    ).toBe(401);
    // Its use count went backwards.
    await step(device.authenticate((await anyone()) as never, { origin: ORIGIN }));
    jar.clear();
    const copied = await step(device.authenticate((await anyone()) as never, { origin: ORIGIN, counter: 0 }));
    expect(copied.status).toBe(401);
    expect(await AdminAuditModel.exists({ action: "passkey_refused", adminId: ada._id })).toBeTruthy();

    // Bo gives his password; Ada's passkey can't finish his sign-in.
    keep(await password(req("POST", "/api/sign-in", { email: bo.email, password: ADMIN_PASSWORD })));
    const options = await json(await passkeyOptions(req("POST", "/x", { purpose: "two-step" })));
    expect((await step(device.authenticate(options as never, { origin: ORIGIN }), "two-step")).status).toBe(401);
    expect(jar.has(ADMIN_COOKIE)).toBe(false);
  });

  it("refuses a turned-off staff member's passkey", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    const { device } = await addPasskey();
    jar.clear();
    await PlatformUserModel.updateOne({ _id: ada._id }, { status: "disabled" });
    const options = await json(await passkeyOptions(req("POST", "/x", { purpose: "sign-in" })));
    expect(
      (
        await passkeyStep(
          req("POST", "/x", {
            purpose: "sign-in",
            response: device.authenticate(options as never, { origin: ORIGIN }),
          }),
        )
      ).status,
    ).toBe(403);
  });
});

describe("a staff member's own passkeys", () => {
  it("adds, renames and removes them, never the last strong way in", async () => {
    const ada = await makePlatformUser({ enrolled: false });
    await PasskeyModel.create({
      ownerType: "platform",
      ownerId: ada._id,
      credentialId: "seed",
      publicKey: Buffer.from("x"),
      name: "Old",
      rpId: "admin.fowlex.com",
    });
    await signedInAs(ada);
    const [seeded] = (await json(await mine())).passkeys;
    const last = await removeMine(req("DELETE", "/x", { password: ADMIN_PASSWORD }), ctx({ id: seeded.id }));
    expect(last.status).toBe(409);
    expect((await json(last)).error.code).toBe("last_method");

    const { id } = await addPasskey();
    expect((await renameMine(req("PATCH", "/x", { name: "Work laptop" }), ctx({ id }))).status).toBe(204);
    expect((await renameMine(req("PATCH", "/x", { name: " " }), ctx({ id }))).status).toBe(400);
    expect((await renameMine(req("PATCH", "/x", { name: "x" }), ctx({ id: "000000000000000000000000" }))).status).toBe(
      404,
    );
    expect((await removeMine(req("DELETE", "/x", { password: "wrong" }), ctx({ id: seeded.id }))).status).toBe(401);
    expect((await removeMine(req("DELETE", "/x", { password: ADMIN_PASSWORD }), ctx({ id: seeded.id }))).status).toBe(
      204,
    );
    expect((await removeMine(req("DELETE", "/x", { password: ADMIN_PASSWORD }), ctx({ id: seeded.id }))).status).toBe(
      404,
    );
    const after = await json(await mine());
    expect(after).toMatchObject({ authenticator: false, passkeys: [{ name: "Work laptop" }] });
    expect(await AdminAuditModel.countDocuments({ action: { $in: ["passkey_added", "passkey_removed"] } })).toBe(2);
  });

  it("refuses a passkey made for another host", async () => {
    const ada = await makePlatformUser();
    await signedInAs(ada);
    const options = await json(await mineOptions(req("POST", "/x")));
    const response = await addMine(
      req("POST", "/x", {
        response: new SoftPasskey().register(options as never, { origin: "https://app.fowlex.com" }),
      }),
    );
    expect(response.status).toBe(400);
  });
});

describe("resetting a business person's two-step from the console", () => {
  it("needs a reason, takes every method away, ends their sessions, and is audited", async () => {
    const farm = await makeFarm({ name: "Green Acres" });
    const member = await makeMember({
      farmId: farm._id,
      email: "ada@farm.ng",
      name: "Ada",
      role: "owner",
      password: "x-password-1",
    });
    await AccountModel.updateOne({ _id: member.accountId }, { totpEnabledAt: new Date(), backupCodeHashes: ["h"] });
    await PasskeyModel.create({
      ownerType: "account",
      ownerId: member.accountId,
      credentialId: "k",
      publicKey: Buffer.from("x"),
      name: "Phone",
      rpId: "app.fowlex.com",
    });
    const staff = await makePlatformUser({ role: "support" });
    await signedInAs(staff);
    const businessId = String(member.businessId);
    expect((await businessProfile(businessId)).people[0]).toMatchObject({ twoStep: true });

    const target = ctx({ id: businessId, userId: String(member._id) });
    expect((await resetPerson(req("DELETE", "/x", {}), target)).status).toBe(400);
    expect(
      (
        await resetPerson(
          req("DELETE", "/x", { reason: "Called in, ID checked" }),
          ctx({ id: businessId, userId: "nope" }),
        )
      ).status,
    ).toBe(404);
    expect((await resetPerson(req("DELETE", "/x", { reason: "Called in, ID checked" }), target)).status).toBe(204);

    const account = await AccountModel.findById(member.accountId).select("+backupCodeHashes").lean();
    expect(account).toMatchObject({ totpEnabledAt: null, backupCodeHashes: [], sessionVersion: 1 });
    expect(await PasskeyModel.countDocuments()).toBe(0);
    expect(await AdminAuditModel.findOne({ action: "support.reply" }).lean()).toMatchObject({
      kind: "reset_two_step",
      reason: "Called in, ID checked",
      before: { authenticator: true, passkeys: 1 },
    });
    expect((await businessProfile(businessId)).people[0]).toMatchObject({ twoStep: false });
  });
});
