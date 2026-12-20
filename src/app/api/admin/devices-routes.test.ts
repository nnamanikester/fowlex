import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as signOutOne } from "./me/devices/[id]/route";
import { DELETE as signOutOthers, GET as devices } from "./me/devices/route";
import { GET as personPhoto } from "./businesses/[id]/people/[userId]/photo/route";
import { DELETE as signOut } from "./session/route";
import { POST as code } from "./sign-in/code/route";
import { POST as password } from "./sign-in/route";
import { getAdmin } from "@/lib/admin/guard";
import { businessProfile } from "@/lib/admin/business-profile";
import { ADMIN_COOKIE, ADMIN_PENDING_COOKIE, verifyAdminSession } from "@/lib/admin/session";
import { AccountModel } from "@/models/account";
import { DeviceSessionModel } from "@/models/device-session";
import { makeMember } from "@/test/actors";
import { ADMIN_PASSWORD, codeAt, makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () =>
    new Headers({ host: "admin.fowlex.com", "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/130.0" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const ORIGIN = "https://admin.fowlex.com";
const req = (path: string, method: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
function keep(response: Response) {
  for (const raw of response.headers.getSetCookie()) {
    const [pair] = raw.split(";");
    const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
    if (name !== ADMIN_COOKIE && name !== ADMIN_PENDING_COOKIE) continue;
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response;
}
/** A whole sign-in in a fresh browser; says the session cookie. */
async function signIn(offset: number) {
  jar.clear();
  keep(await password(req("/api/sign-in", "POST", { email: "ada@fowlex.com", password: ADMIN_PASSWORD })));
  keep(await code(req("/api/sign-in/code", "POST", { code: codeAt(Date.now(), offset) })));
  return jar.get(ADMIN_COOKIE)!;
}

describe("the console's signed-in devices", () => {
  it("lists each sign-in, signs one out, and every other one", async () => {
    await makePlatformUser();
    const laptop = await signIn(-1);
    const phone = await signIn(0);
    const tablet = await signIn(1);
    const list = (await (await devices()).json()).devices as {
      id: string;
      name: string;
      current: boolean;
      method: string;
    }[];
    expect(list).toHaveLength(3);
    expect(list.filter((d) => d.current)).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Chrome on Mac", method: "two-step" });

    // From the tablet: the laptop signed out.
    const laptopId = (await verifyAdminSession(laptop))!.sessionId!;
    expect((await signOutOne(req("/x", "DELETE"), { params: Promise.resolve({ id: laptopId }) })).status).toBe(204);
    expect((await signOutOne(req("/x", "DELETE"), { params: Promise.resolve({ id: laptopId }) })).status).toBe(404);
    jar.set(ADMIN_COOKIE, laptop);
    expect(await getAdmin()).toBeNull();

    // Every other one: only the tablet stays.
    jar.set(ADMIN_COOKIE, tablet);
    keep(await signOutOthers());
    expect(await getAdmin()).not.toBeNull();
    jar.set(ADMIN_COOKIE, phone);
    expect(await getAdmin()).toBeNull();
    expect(await DeviceSessionModel.countDocuments({ endedAt: null })).toBe(1);
  });

  it("signing out ends this device", async () => {
    await makePlatformUser();
    await signIn(0);
    keep(await signOut());
    expect(await DeviceSessionModel.countDocuments({ endedAt: null })).toBe(0);
  });
});

describe("a business person's photo in the console", () => {
  it("is shown on People, served to staff who read businesses, and 404 for anyone else's", async () => {
    const farm = await makeFarm({ name: "Green Acres" });
    const member = await makeMember({ farmId: farm._id, email: "chika@farm.ng", name: "Chika", role: "owner" });
    await AccountModel.updateOne(
      { _id: member.accountId },
      { photo: Buffer.from([9, 9]), photoType: "image/png", photoAt: new Date("2026-12-20T10:00:00Z") },
    );
    await makePlatformUser({ role: "support" });
    await signIn(0);
    const businessId = String(member.businessId);
    const [person] = (await businessProfile(businessId)).people;
    expect(person.photo).toBe(
      `/api/businesses/${businessId}/people/${String(member._id)}/photo?v=${Date.parse("2026-12-20T10:00:00Z")}`,
    );
    const served = await personPhoto(req("/x", "GET"), {
      params: Promise.resolve({ id: businessId, userId: String(member._id) }),
    });
    expect(served.headers.get("Content-Type")).toBe("image/png");
    const other = await personPhoto(req("/x", "GET"), {
      params: Promise.resolve({ id: "000000000000000000000000", userId: String(member._id) }),
    });
    expect(other.status).toBe(404);
  });
});
