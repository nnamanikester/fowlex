import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";

import { POST as login } from "./login/route";
import { POST as passkeyOptions } from "./passkey/options/route";
import { POST as passkeySignIn } from "./passkey/route";
import { POST as reset } from "./reset/route";
import { DELETE as signOut } from "./session/route";
import { GET as twoStepMethods, POST as twoStep } from "./two-step/route";
import { DELETE as removeAuthenticator, POST as startAuthenticator } from "../account/authenticator/route";
import { POST as confirmAuthenticator } from "../account/authenticator/confirm/route";
import { POST as newBackupCodes } from "../account/backup-codes/route";
import { DELETE as signOutDevice } from "../account/devices/[id]/route";
import { DELETE as signOutOthers } from "../account/devices/route";
import { DELETE as removePasskey, PATCH as renamePasskey } from "../account/passkeys/[id]/route";
import { POST as addPasskey } from "../account/passkeys/route";
import { POST as addPasskeyOptions } from "../account/passkeys/options/route";
import { GET as security } from "../account/security/route";
import { POST as later } from "../account/two-step/later/route";
import { GET as listCustomers } from "../customers/route";
import { base32Decode, hotp, stepAt } from "@/lib/admin/totp";
import { getSessionUser } from "@/lib/auth/current-user";
import { SESSION_COOKIE, TWO_STEP_COOKIE, verifySession } from "@/lib/auth/jwt";
import { requestPasswordReset } from "@/lib/auth/service";
import { outbox } from "@/lib/email";
import { AccountModel } from "@/models/account";
import { AuditLogModel } from "@/models/audit-log";
import { DeviceSessionModel } from "@/models/device-session";
import { PasskeyModel } from "@/models/passkey";
import { makeMember } from "@/test/actors";
import { ensureTotpKey } from "@/test/admin";
import { makeFarm } from "@/test/farm";
import { startAtFreshWindow } from "@/test/clock";
import { setupTestDb } from "@/test/db";
import { SoftPasskey } from "@/test/webauthn";

// The browser: its cookies (kept from each answer) and its user agent.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () =>
    new Headers({
      "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1",
    }),
}));

setupTestDb();
// Tries are counted in fixed windows: start each test at a fresh one.
beforeEach(startAtFreshWindow);
afterEach(() => vi.useRealTimers());
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  ensureTotpKey();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const ORIGIN = "https://app.fowlex.com";
const PASSWORD = "right-password-1";
const request = (path: string, method: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
const post = (path: string, body: unknown = {}) => request(path, "POST", body);
const params = <T>(value: T) => ({ params: Promise.resolve(value) });

function keep(response: Response) {
  for (const raw of response.headers.getSetCookie()) {
    const [pair] = raw.split(";");
    const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response;
}

async function seed(role: "owner" | "finance" | "sales" = "owner", email = "ada@fowlex.com") {
  const farm = await makeFarm({ name: "Fowlex Farms" });
  const member = await makeMember({ farmId: farm._id, email, name: "Ada", role, password: PASSWORD });
  return { farm, member, accountId: String(member.accountId) };
}
const signIn = async (email = "ada@fowlex.com", password = PASSWORD) =>
  keep(await login(post("/api/auth/login", { email, password })));
const json = async (response: Response) => (await response.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Turns on the authenticator for whoever is signed in. Says its secret and the backup codes. */
async function setUpAuthenticator() {
  // Sent as a request, so the guard knows it's the account's own route.
  const start = startAuthenticator as unknown as (request: Request) => Promise<Response>;
  const { secret } = await json(await start(post("/api/account/authenticator")));
  const code = hotp(base32Decode(secret), stepAt(Date.now()));
  const { backupCodes } = await json(await confirmAuthenticator(post("/api/account/authenticator/confirm", { code })));
  return { secret, backupCodes: backupCodes as string[] };
}
const codeFor = (secret: string, offset = 0) => hotp(base32Decode(secret), stepAt(Date.now()) + offset);

/** Adds a passkey for whoever is signed in. */
async function setUpPasskey(device = new SoftPasskey(), name = "Ada's iPhone") {
  const options = await json(await addPasskeyOptions(post("/api/account/passkeys/options")));
  const response = await addPasskey(
    post("/api/account/passkeys", { response: device.register(options as never, { origin: ORIGIN }), name }),
  );
  expect(response.status).toBe(201);
  return { device, ...(await json(response)) } as {
    device: SoftPasskey;
    passkey: { id: string };
    backupCodes: string[] | null;
  };
}

describe("two-step sign-in with an authenticator app", () => {
  it("an owner with two-step on can't sign in with only the password; the code finishes it", async () => {
    await seed();
    await signIn();
    const { secret, backupCodes } = await setUpAuthenticator();
    expect(backupCodes).toHaveLength(10);
    keep(await signOut());

    const first = await signIn();
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ next: "two-step", methods: { code: true, passkey: false } });
    // The password alone opens nothing.
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(jar.has(TWO_STEP_COOKIE)).toBe(true);
    expect(await getSessionUser()).toBeNull();
    expect(await json(await twoStepMethods())).toMatchObject({ methods: { code: true, passkey: false, backup: true } });

    const wrong = await twoStep(post("/api/auth/two-step", { code: "000000" }));
    expect(wrong.status).toBe(401);
    const right = keep(await twoStep(post("/api/auth/two-step", { code: codeFor(secret, 1) })));
    expect(right.status).toBe(200);
    expect(await right.json()).toMatchObject({ role: "owner", home: "/today" });
    expect(jar.has(TWO_STEP_COOKIE)).toBe(false);
    const session = await verifySession(jar.get(SESSION_COOKIE));
    expect(session?.sessionId).toBeTruthy();
    expect(await DeviceSessionModel.findById(session!.sessionId).lean()).toMatchObject({ method: "two-step" });
  });

  it("a backup code works once", async () => {
    await seed();
    await signIn();
    const { backupCodes } = await setUpAuthenticator();
    keep(await signOut());

    await signIn();
    const used = keep(await twoStep(post("/api/auth/two-step", { backupCode: backupCodes[0].toUpperCase() })));
    expect(used.status).toBe(200);
    keep(await signOut());

    await signIn();
    const again = await twoStep(post("/api/auth/two-step", { backupCode: backupCodes[0] }));
    expect(again.status).toBe(401);
    expect((await again.json()).error.message).toMatch(/used already/);
    expect((await twoStep(post("/api/auth/two-step", { backupCode: backupCodes[1] }))).status).toBe(200);
  });

  it("asks to start again without a password first, and for a missing code", async () => {
    await seed();
    expect((await twoStep(post("/api/auth/two-step", { code: "123456" }))).status).toBe(401);
    expect((await twoStepMethods()).status).toBe(401);
    await signIn();
    await setUpAuthenticator();
    keep(await signOut());
    await signIn();
    expect((await twoStep(post("/api/auth/two-step", {}))).status).toBe(400);
  });

  it("pauses after five wrong codes in a row, like wrong passwords", async () => {
    await seed();
    await signIn();
    const { secret } = await setUpAuthenticator();
    keep(await signOut());
    await signIn();
    for (let i = 0; i < 5; i++) await twoStep(post("/api/auth/two-step", { code: "000000" }));
    const locked = await twoStep(post("/api/auth/two-step", { code: codeFor(secret) }));
    expect(locked.status).toBe(429);
    expect((await locked.json()).error.code).toBe("locked");
  });

  it("a reset link proves the email, not the phone: the second step still comes next", async () => {
    await seed();
    await signIn();
    await setUpAuthenticator();
    keep(await signOut());
    await requestPasswordReset("ada@fowlex.com", ORIGIN);
    const token = new URL(
      outbox()
        .findLast((m) => m.to === "ada@fowlex.com")!
        .text.match(/https?:\/\/\S+/)![0],
    ).searchParams.get("token");
    const answer = keep(await reset(post("/api/auth/reset", { token, password: "a-new-password-2" })));
    expect(await answer.json()).toMatchObject({ next: "two-step" });
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });
});

describe("passkeys", () => {
  it("an owner with only a passkey signs in with it alone, and that satisfies required two-step", async () => {
    const { accountId } = await seed();
    await signIn();
    // Required, and not set up yet: asked.
    expect((await getSessionUser())?.twoStep).toBe("grace");
    const { device, backupCodes } = await setUpPasskey();
    expect(backupCodes).toHaveLength(10);
    expect((await getSessionUser())?.twoStep).toBeUndefined();
    keep(await signOut());

    const options = await json(await passkeyOptions(post("/api/auth/passkey/options", { purpose: "sign-in" })));
    expect(options.allowCredentials).toEqual([]);
    const done = keep(
      await passkeySignIn(
        post("/api/auth/passkey", {
          purpose: "sign-in",
          response: device.authenticate(options as never, { origin: ORIGIN }),
        }),
      ),
    );
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ role: "owner", home: "/today" });
    const user = await getSessionUser();
    expect(user?.accountId).toBe(accountId);
    expect(user?.twoStep).toBeUndefined();
    expect((await PasskeyModel.findOne().lean())?.lastUsedAt).toBeInstanceOf(Date);
  });

  it("stands in for the code after a password, and only the person's own passkey does", async () => {
    await seed("owner", "ada@fowlex.com");
    await signIn("ada@fowlex.com");
    const ada = await setUpPasskey();
    keep(await signOut());
    await seed("owner", "bola@fowlex.com");
    await signIn("bola@fowlex.com");
    await setUpPasskey(new SoftPasskey(), "Bola's laptop");
    keep(await signOut());

    // Bola gives her password; Ada's passkey can't finish her sign-in.
    const first = await json(await signIn("bola@fowlex.com"));
    expect(first).toMatchObject({ next: "two-step", methods: { code: false, passkey: true } });
    const options = await json(await passkeyOptions(post("/api/auth/passkey/options", { purpose: "two-step" })));
    expect(options.allowCredentials).toHaveLength(1);
    const refused = await passkeySignIn(
      post("/api/auth/passkey", {
        purpose: "two-step",
        response: ada.device.authenticate(options as never, { origin: ORIGIN }),
      }),
    );
    expect(refused.status).toBe(401);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("refuses a used challenge, another origin, and a count that went backwards (logged)", async () => {
    const { member } = await seed();
    await signIn();
    const { device } = await setUpPasskey();
    keep(await signOut());
    const anyone = async () => json(await passkeyOptions(post("/api/auth/passkey/options", { purpose: "sign-in" })));

    const options = await anyone();
    const response = device.authenticate(options as never, { origin: ORIGIN });
    expect((await passkeySignIn(post("/api/auth/passkey", { purpose: "sign-in", response }))).status).toBe(200);
    keep(await signOut());
    expect((await passkeySignIn(post("/api/auth/passkey", { purpose: "sign-in", response }))).status).toBe(401);

    const elsewhere = device.authenticate((await anyone()) as never, { origin: "https://fowlex.com" });
    expect((await passkeySignIn(post("/api/auth/passkey", { purpose: "sign-in", response: elsewhere }))).status).toBe(
      401,
    );

    const copied = device.authenticate((await anyone()) as never, { origin: ORIGIN, counter: 0 });
    expect((await passkeySignIn(post("/api/auth/passkey", { purpose: "sign-in", response: copied }))).status).toBe(401);
    expect(await AuditLogModel.exists({ event: "passkey_refused", businessId: member.businessId })).toBeTruthy();
  });

  it("asks to start again for a second step without a password", async () => {
    await seed();
    expect((await passkeyOptions(post("/api/auth/passkey/options", { purpose: "two-step" }))).status).toBe(401);
    expect((await passkeySignIn(post("/api/auth/passkey", { purpose: "two-step", response: {} }))).status).toBe(401);
  });

  it("renames and removes passkeys, needs the password to remove, and never the last strong method", async () => {
    await seed();
    await signIn();
    const first = await setUpPasskey();
    // The only strong method: can't go.
    const last = await removePasskey(
      request(`/api/account/passkeys/${first.passkey.id}`, "DELETE", { password: PASSWORD }),
      params({ id: first.passkey.id }),
    );
    expect(last.status).toBe(409);
    expect((await last.json()).error).toMatchObject({ code: "last_method" });

    const second = await setUpPasskey(new SoftPasskey(), "Work laptop");
    expect(
      (await renamePasskey(request("/x", "PATCH", { name: "Home laptop" }), params({ id: second.passkey.id }))).status,
    ).toBe(204);
    expect((await renamePasskey(request("/x", "PATCH", { name: "" }), params({ id: second.passkey.id }))).status).toBe(
      400,
    );
    expect(
      (await renamePasskey(request("/x", "PATCH", { name: "x" }), params({ id: "000000000000000000000000" }))).status,
    ).toBe(404);

    const noPassword = await removePasskey(
      request("/x", "DELETE", { password: "wrong" }),
      params({ id: first.passkey.id }),
    );
    expect(noPassword.status).toBe(401);
    expect(
      (await removePasskey(request("/x", "DELETE", { password: PASSWORD }), params({ id: first.passkey.id }))).status,
    ).toBe(204);
    const page = await json(await security());
    expect(page.passkeys.map((p: { name: string }) => p.name)).toEqual(["Home laptop"]);
  });

  it("won't add a passkey answered for another host", async () => {
    await seed();
    await signIn();
    const options = await json(await addPasskeyOptions(post("/api/account/passkeys/options")));
    const response = await addPasskey(
      post("/api/account/passkeys", {
        response: new SoftPasskey().register(options as never, { origin: "https://evil.com" }),
        name: "x",
      }),
    );
    expect(response.status).toBe(400);
  });
});

describe("the authenticator app and backup codes on the Security page", () => {
  it("removes the authenticator only with another strong method, and makes new backup codes with the password", async () => {
    await seed();
    await signIn();
    await setUpAuthenticator();
    expect((await removeAuthenticator(request("/x", "DELETE", { password: PASSWORD }))).status).toBe(409);
    await setUpPasskey();
    const fresh = await json(await newBackupCodes(post("/x", { password: PASSWORD })));
    expect(fresh.backupCodes).toHaveLength(10);
    expect((await newBackupCodes(post("/x", { password: "nope" }))).status).toBe(401);
    expect((await removeAuthenticator(request("/x", "DELETE", { password: PASSWORD }))).status).toBe(204);
    const page = await json(await security());
    expect(page).toMatchObject({ required: true, on: true, authenticator: false, backupCodesLeft: 10 });
  });

  it("refuses a wrong code while setting up, and new backup codes before two-step is on", async () => {
    await seed("sales");
    await signIn();
    await startAuthenticator();
    expect((await confirmAuthenticator(post("/x", { code: "000000" }))).status).toBe(400);
    expect((await newBackupCodes(post("/x", { password: PASSWORD }))).status).toBe(409);
    expect(await json(await security())).toMatchObject({ required: false, on: false, due: null });
  });
});

describe("required two-step for owners and finance", () => {
  it("asks finance too, gives a week of 'Not now', then nothing but setting it up", async () => {
    const { accountId } = await seed("finance");
    await signIn();
    expect((await getSessionUser())?.twoStep).toBe("grace");
    const snoozed = keep(await later());
    expect(snoozed.status).toBe(200);
    expect(snoozed.headers.getSetCookie().join()).toMatch(/fowlex_two_step_later=1/);
    expect((await listCustomers(new Request("https://app.fowlex.com/api/customers"))).status).toBe(200);

    // The week is over.
    await AccountModel.updateOne({ _id: accountId }, { twoStepGraceUntil: new Date(Date.now() - 1000) });
    expect((await getSessionUser())?.twoStep).toBe("due");
    expect(
      (await (later as unknown as (r: Request) => Promise<Response>)(post("/api/account/two-step/later"))).status,
    ).toBe(409);
    const refused = await listCustomers(new Request("https://app.fowlex.com/api/customers"));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("two_step_required");
    // Setting it up still works, and then everything does.
    await setUpAuthenticator();
    expect((await listCustomers(new Request("https://app.fowlex.com/api/customers"))).status).toBe(200);
  });

  it("doesn't ask people who can't move money", async () => {
    await seed("sales");
    await signIn();
    expect((await getSessionUser())?.twoStep).toBeUndefined();
    expect((await later()).status).toBe(409);
  });
});

describe("signed-in devices", () => {
  it("lists each device, signs one out, and signs out everywhere else", async () => {
    const { accountId, member } = await seed("sales");
    await signIn();
    const phone = jar.get(SESSION_COOKIE)!;
    jar.clear();
    await signIn();
    const laptop = jar.get(SESSION_COOKIE)!;

    const { devices } = await json(await security());
    expect(devices).toHaveLength(2);
    expect(devices.filter((d: { current: boolean }) => d.current)).toHaveLength(1);
    expect(devices[0]).toMatchObject({ name: "Safari on iPhone", method: "password" });

    // Sign the phone out from the laptop.
    const phoneId = (await verifySession(phone))!.sessionId!;
    expect((await signOutDevice(request("/x", "DELETE"), params({ id: phoneId }))).status).toBe(204);
    expect((await signOutDevice(request("/x", "DELETE"), params({ id: phoneId }))).status).toBe(404);
    jar.set(SESSION_COOKIE, phone);
    expect(await getSessionUser()).toBeNull();

    // A third device, then "sign out everywhere else" from the laptop: only the laptop stays.
    jar.clear();
    await signIn();
    const tablet = jar.get(SESSION_COOKIE)!;
    jar.set(SESSION_COOKIE, laptop);
    keep(await signOutOthers(request("/x", "DELETE")));
    expect(await getSessionUser()).not.toBeNull();
    jar.set(SESSION_COOKIE, tablet);
    expect(await getSessionUser()).toBeNull();
    expect(await DeviceSessionModel.countDocuments({ accountId, endedAt: null })).toBe(1);
    expect(await AuditLogModel.exists({ event: "signed_out_everywhere", businessId: member.businessId })).toBeTruthy();
  });

  it("signing out ends this device", async () => {
    await seed("sales");
    await signIn();
    keep(await signOut());
    expect(await DeviceSessionModel.countDocuments({ endedAt: null })).toBe(0);
  });
});
