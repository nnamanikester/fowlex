import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as profile, PATCH as updateProfile } from "./route";
import { POST as requestEmail } from "./email/route";
import { POST as confirmEmail } from "./email/confirm/route";
import { POST as changePassword } from "./password/route";
import { DELETE as removePhoto, GET as photo, POST as uploadPhoto } from "./photo/route";
import { POST as forgot } from "../auth/forgot/route";
import { POST as accept } from "../auth/invite/route";
import { POST as login } from "../auth/login/route";
import { POST as reset } from "../auth/reset/route";
import { getSessionUser } from "@/lib/auth/current-user";
import { SESSION_COOKIE } from "@/lib/auth/jwt";
import { RESET_MINUTES } from "@/lib/auth/service";
import { outbox } from "@/lib/email";
import { inviteUser } from "@/lib/users/service";
import { AccountModel } from "@/models/account";
import { DeviceSessionModel } from "@/models/device-session";
import { UserModel } from "@/models/user";
import { makeMember } from "@/test/actors";
import { makeFarm } from "@/test/farm";
import { setupTestDb } from "@/test/db";
import { realFile } from "@/test/files";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const ORIGIN = "https://app.fowlex.com";
const PASSWORD = "right-password-1";
const req = (path: string, method: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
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
async function seed(email = "ada@fowlex.com") {
  const farm = await makeFarm({ name: "Fowlex Farms" });
  const member = await makeMember({ farmId: farm._id, email, name: "Ada Obi", role: "sales", password: PASSWORD });
  return { farm, member, accountId: String(member.accountId) };
}
const signIn = async (password = PASSWORD, email = "ada@fowlex.com") =>
  keep(await login(req("/api/auth/login", "POST", { email, password })));
const lastTo = (email: string) => outbox().findLast((m) => m.to === email);
const codeIn = (email: string) => lastTo(email)!.text.match(/\b\d{6}\b/)![0];
const linkTo = (email: string) =>
  new URL(lastTo(email)!.text.match(/https?:\/\/\S+reset-password\S*/)![0]).searchParams.get("token")!;

describe("changing the password", () => {
  it("needs the current one, signs out the other devices, keeps this one, and emails the person", async () => {
    const { accountId } = await seed();
    await signIn();
    const other = jar.get(SESSION_COOKIE)!;
    jar.clear();
    await signIn();

    const wrong = await changePassword(
      req("/api/account/password", "POST", { current: "nope", next: "a-new-password-2" }),
    );
    expect(wrong.status).toBe(401);
    expect((await json(wrong)).error.field).toBe("current");
    expect((await changePassword(req("/x", "POST", { current: PASSWORD, next: "short" }))).status).toBe(400);
    expect((await changePassword(req("/x", "POST", { current: PASSWORD, next: PASSWORD }))).status).toBe(400);

    keep(await changePassword(req("/x", "POST", { current: PASSWORD, next: "a-new-password-2" })));
    // This device carries on; the other is signed out.
    expect(await getSessionUser()).not.toBeNull();
    jar.set(SESSION_COOKIE, other);
    expect(await getSessionUser()).toBeNull();
    expect(await DeviceSessionModel.countDocuments({ accountId, endedAt: null })).toBe(1);
    expect(lastTo("ada@fowlex.com")?.subject).toBe("Your Fowlex password was changed");
    // The old password no longer works; the new one does.
    jar.clear();
    expect((await signIn()).status).toBe(401);
    expect((await signIn("a-new-password-2")).status).toBe(200);
  });
});

describe("forgot password", () => {
  it("answers the same for an unknown email as a known one, and only emails the known one", async () => {
    await seed();
    const known = await forgot(req("/api/auth/forgot", "POST", { email: "ada@fowlex.com" }));
    const unknown = await forgot(req("/api/auth/forgot", "POST", { email: "nobody@fowlex.com" }));
    expect([known.status, unknown.status]).toEqual([200, 200]);
    expect(await json(known)).toEqual(await json(unknown));
    expect(lastTo("nobody@fowlex.com")).toBeUndefined();
    expect(lastTo("ada@fowlex.com")?.subject).toBe("Reset your Fowlex password");
  });

  it("works once, signs out every device and emails the person", async () => {
    const { accountId } = await seed();
    await signIn();
    const before = jar.get(SESSION_COOKIE)!;
    await forgot(req("/api/auth/forgot", "POST", { email: "ada@fowlex.com" }));
    const token = linkTo("ada@fowlex.com");
    jar.clear();
    const first = keep(await reset(req("/api/auth/reset", "POST", { token, password: "brand-new-pass-3" })));
    expect(first.status).toBe(200);
    expect(lastTo("ada@fowlex.com")?.subject).toBe("Your Fowlex password was changed");
    expect((await reset(req("/api/auth/reset", "POST", { token, password: "another-pass-4" }))).status).toBe(400);
    jar.set(SESSION_COOKIE, before);
    expect(await getSessionUser()).toBeNull();
    // Only the device the reset signed in is left.
    expect(await DeviceSessionModel.countDocuments({ accountId, endedAt: null })).toBe(1);
  });

  it("doesn't work after an hour", async () => {
    await seed();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
      await forgot(req("/api/auth/forgot", "POST", { email: "ada@fowlex.com" }));
      const token = linkTo("ada@fowlex.com");
      vi.setSystemTime(new Date(Date.now() + RESET_MINUTES * 60_000 + 1000));
      expect((await reset(req("/api/auth/reset", "POST", { token, password: "brand-new-pass-3" }))).status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it("works for someone who joined by invite", async () => {
    const { farm, member } = await seed();
    const owner = {
      id: String(member._id),
      accountId: String(member.accountId),
      businessId: String(member.businessId),
      farmId: String(farm._id),
      access: { allFarms: true, farmIds: [] },
      name: "Ada Obi",
      email: "ada@fowlex.com",
      role: "owner" as const,
    };
    await inviteUser(owner, { email: "bola@fowlex.com", role: "staff" }, ORIGIN);
    const token = new URL(lastTo("bola@fowlex.com")!.text.match(/https?:\/\/\S+/)![0]).searchParams.get("token")!;
    expect(
      (await accept(req("/api/auth/invite", "POST", { token, name: "Bola", password: "bola-password-1" }))).status,
    ).toBe(200);
    jar.clear();
    await forgot(req("/api/auth/forgot", "POST", { email: "bola@fowlex.com" }));
    const resetToken = linkTo("bola@fowlex.com");
    expect(
      (await reset(req("/api/auth/reset", "POST", { token: resetToken, password: "bola-password-2" }))).status,
    ).toBe(200);
  });
});

describe("changing the email", () => {
  it("only applies after the code sent to the new address, and tells the old one", async () => {
    const { accountId, member } = await seed();
    await signIn();
    const asked = await requestEmail(req("/api/account/email", "POST", { email: "Ada.New@Fowlex.com" }));
    expect(await json(asked)).toEqual({ sentTo: "ada.new@fowlex.com", minutes: 30 });
    expect(lastTo("ada@fowlex.com")?.subject).toBe("Someone asked to change your Fowlex email");
    // Not yet: still the old address.
    expect((await AccountModel.findById(accountId).lean())!.email).toBe("ada@fowlex.com");
    expect((await json(await profile())).pendingEmail).toBe("ada.new@fowlex.com");

    expect((await confirmEmail(req("/x", "POST", { code: "000000" }))).status).toBe(400);
    expect((await confirmEmail(req("/x", "POST", { code: "abc" }))).status).toBe(400);
    const done = await confirmEmail(req("/x", "POST", { code: codeIn("ada.new@fowlex.com") }));
    expect(await json(done)).toEqual({ email: "ada.new@fowlex.com" });
    expect((await AccountModel.findById(accountId).lean())!.email).toBe("ada.new@fowlex.com");
    expect(
      (await UserModel.findById(member._id).setOptions({ withDeleted: true, allBusinesses: true }).lean())?.email,
    ).toBe("ada.new@fowlex.com");
    expect(lastTo("ada@fowlex.com")?.subject).toBe("Your Fowlex email was changed");
    // Signing in uses the new address.
    jar.clear();
    expect((await signIn(PASSWORD, "ada.new@fowlex.com")).status).toBe(200);
  });

  it("refuses the same address, a bad one, one that's taken, and a code that ran out", async () => {
    await seed();
    await seed("bola@fowlex.com");
    await signIn();
    expect((await requestEmail(req("/x", "POST", { email: "ada@fowlex.com" }))).status).toBe(400);
    expect((await requestEmail(req("/x", "POST", { email: "not-an-email" }))).status).toBe(400);
    expect((await requestEmail(req("/x", "POST", { email: "bola@fowlex.com" }))).status).toBe(409);
    expect((await confirmEmail(req("/x", "POST", { code: "123456" }))).status).toBe(400);
  });

  it("spends the code after five wrong tries", async () => {
    await seed();
    await signIn();
    await requestEmail(req("/x", "POST", { email: "ada.new@fowlex.com" }));
    for (let i = 0; i < 5; i++) await confirmEmail(req("/x", "POST", { code: "000000" }));
    const after = await confirmEmail(req("/x", "POST", { code: codeIn("ada.new@fowlex.com") }));
    expect(after.status).toBe(400);
  });
});

describe("profile and photo", () => {
  it("changes the name (on every membership) and phone, and checks them", async () => {
    const { member } = await seed();
    await signIn();
    const saved = await json(
      await updateProfile(req("/api/account", "PATCH", { name: "  Ada   Okafor ", phone: "0803 123 4567" })),
    );
    expect(saved).toMatchObject({ name: "Ada Okafor", phone: "+2348031234567" });
    expect((await UserModel.findById(member._id).setOptions({ allBusinesses: true }).lean())?.name).toBe("Ada Okafor");
    expect((await updateProfile(req("/x", "PATCH", { name: "A" }))).status).toBe(400);
    expect((await updateProfile(req("/x", "PATCH", { phone: "12" }))).status).toBe(400);
    expect(await json(await updateProfile(req("/x", "PATCH", { phone: "" })))).toMatchObject({ phone: "" });
  });

  it("keeps a small photo, serves it to the person, and removes it", async () => {
    await seed();
    await signIn();
    expect((await photo()).status).toBe(404);
    const form = new FormData();
    form.set("photo", realFile("image/jpeg", 8, "me.jpg"));
    expect((await uploadPhoto(new Request(`${ORIGIN}/api/account/photo`, { method: "POST", body: form }))).status).toBe(
      204,
    );
    const served = await photo();
    expect(served.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(
      new Uint8Array(await realFile("image/jpeg", 8).arrayBuffer()),
    );
    // A "photo" that's really a page is refused.
    const page = new FormData();
    page.set("photo", new File(["<html><script>alert(1)</script>"], "me.jpg", { type: "image/jpeg" }));
    expect((await uploadPhoto(new Request(`${ORIGIN}/x`, { method: "POST", body: page }))).status).toBe(400);
    expect((await json(await profile())).photoAt).toBeTruthy();

    const wrong = new FormData();
    wrong.set("photo", new File(["x"], "me.gif", { type: "image/gif" }));
    expect((await uploadPhoto(new Request(`${ORIGIN}/x`, { method: "POST", body: wrong }))).status).toBe(400);
    const big = new FormData();
    big.set("photo", new File([new Uint8Array(300 * 1024)], "big.jpg", { type: "image/jpeg" }));
    expect((await uploadPhoto(new Request(`${ORIGIN}/x`, { method: "POST", body: big }))).status).toBe(413);
    expect((await uploadPhoto(new Request(`${ORIGIN}/x`, { method: "POST", body: new FormData() }))).status).toBe(400);

    expect((await removePhoto()).status).toBe(204);
    expect((await photo()).status).toBe(404);
  });
});
