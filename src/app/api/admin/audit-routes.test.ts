import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as row } from "./audit/[id]/route";
import { GET as audit } from "./audit/route";
import { POST as code } from "./sign-in/code/route";
import { POST as confirm } from "./sign-in/enrol/confirm/route";
import { POST as enrol } from "./sign-in/enrol/route";
import { POST as password } from "./sign-in/route";
import { DELETE as signOut } from "./session/route";
import { ADMIN_COOKIE, ADMIN_PENDING_COOKIE, signAdminSession } from "@/lib/admin/session";
import { base32Decode, hotp, stepAt } from "@/lib/admin/totp";
import type { AdminRole } from "@/lib/admin/permissions";
import { AdminAuditModel } from "@/models/admin-audit";
import { ADMIN_PASSWORD, codeAt, makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () =>
    new Headers({ host: "admin.fowlex.com", "x-forwarded-for": "102.89.1.7", "user-agent": "Mozilla/5.0 (test)" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const ORIGIN = "https://admin.fowlex.com";
const post = (path: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body) });
function keep(response: Response) {
  for (const name of [ADMIN_COOKIE, ADMIN_PENDING_COOKIE]) {
    const value = response.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${name}=`))
      ?.split(";")[0]
      .split("=")[1];
    if (value === undefined) continue;
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response;
}
const logged = async () =>
  (await AdminAuditModel.find().sort({ at: 1, _id: 1 }).lean()).map((r) => ({
    action: r.action,
    kind: r.kind,
    email: r.adminEmail,
  }));

describe("sign-ins in the admin audit log", () => {
  it("logs failed passwords (with the email typed), wrong codes, sign-ins and sign-outs, with where from", async () => {
    await makePlatformUser();
    await password(post("/api/sign-in", { email: "nobody@fowlex.com", password: "x" }));
    await password(post("/api/sign-in", { email: "ada@fowlex.com", password: "wrong" }));
    keep(await password(post("/api/sign-in", { email: "ada@fowlex.com", password: ADMIN_PASSWORD })));
    await code(post("/api/sign-in/code", { code: "000000" }));
    keep(await code(post("/api/sign-in/code", { code: codeAt(Date.now()) })));
    await signOut();

    expect(await logged()).toEqual([
      { action: "sign_in_failed", kind: "password", email: "nobody@fowlex.com" },
      { action: "sign_in_failed", kind: "password", email: "ada@fowlex.com" },
      { action: "sign_in_failed", kind: "code", email: "ada@fowlex.com" },
      { action: "sign_in", kind: "code", email: "ada@fowlex.com" },
      { action: "sign_out", kind: null, email: "ada@fowlex.com" },
    ]);
    const rows = await AdminAuditModel.find().lean();
    expect(rows.every((r) => r.ip === "102.89.1.7" && r.userAgent === "Mozilla/5.0 (test)")).toBe(true);
    expect(rows.filter((r) => r.adminId)).toHaveLength(4);
  });

  it("logs a lock, a turned-off account, a recovery code and an enrolment", async () => {
    await makePlatformUser({ email: "off@fowlex.com", status: "disabled" });
    await password(post("/api/sign-in", { email: "off@fowlex.com", password: ADMIN_PASSWORD }));
    await makePlatformUser({ email: "bo@fowlex.com" });
    for (let i = 0; i < 5; i++) await password(post("/api/sign-in", { email: "bo@fowlex.com", password: "wrong" }));

    await makePlatformUser({ email: "cy@fowlex.com" });
    keep(await password(post("/api/sign-in", { email: "cy@fowlex.com", password: ADMIN_PASSWORD })));
    keep(await code(post("/api/sign-in/code", { recoveryCode: "abcde-fghjk" })));

    jar.clear();
    await makePlatformUser({ email: "di@fowlex.com", enrolled: false });
    keep(await password(post("/api/sign-in", { email: "di@fowlex.com", password: ADMIN_PASSWORD })));
    const { secret } = await (await enrol()).json();
    await confirm(post("/api/sign-in/enrol/confirm", { code: "000000" }));
    await confirm(post("/api/sign-in/enrol/confirm", { code: hotp(base32Decode(secret), stepAt(Date.now())) }));

    const rows = await logged();
    expect(rows).toContainEqual({ action: "sign_in_failed", kind: "turned_off", email: "off@fowlex.com" });
    expect(rows.filter((r) => r.email === "bo@fowlex.com").map((r) => r.action)).toEqual([
      ...Array(4).fill("sign_in_failed"),
      "sign_in_locked",
    ]);
    expect(rows).toContainEqual({ action: "sign_in", kind: "recovery_code", email: "cy@fowlex.com" });
    expect(rows.filter((r) => r.email === "di@fowlex.com")).toEqual([
      { action: "sign_in_failed", kind: "enrolment", email: "di@fowlex.com" },
      { action: "authenticator_enrolled", kind: null, email: "di@fowlex.com" },
      { action: "sign_in", kind: "enrolment", email: "di@fowlex.com" },
    ]);
  });
});

describe("GET /api/audit", () => {
  async function signInAs(role: AdminRole) {
    const user = await makePlatformUser({ role, email: `${role}@fowlex.com`, name: role });
    jar.set(
      ADMIN_COOKIE,
      await signAdminSession({ adminId: user.id, sessionVersion: 0, authTime: Math.floor(Date.now() / 1000) }),
    );
    return user;
  }
  const get = (query = "") => audit(new Request(`${ORIGIN}/api/audit${query}`));

  it("lists the log for staff who may read it, with the staff for the filter", async () => {
    const reader = await signInAs("read_only");
    // Logged as signing out; the cookie stays in this test's jar, so it can still read.
    await signOut();
    const response = await get(`?admin=${reader.id}&action=sign_out`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({ action: "sign_out", admin: { email: "read_only@fowlex.com" } });
    expect(body.staff).toEqual([{ id: reader.id, name: "read_only", email: "read_only@fowlex.com" }]);
    expect(body).toMatchObject({ total: 1, size: 50, page: 1, next: null });
    expect(body.counts).toMatchObject({ sign_ins: 1, changes: 0 });
    // Every row one request wrote carries its id; the row opens in full.
    const [signedOut] = body.rows;
    expect(signedOut.requestId).toMatch(/^[0-9a-f-]{36}$/);
    const opened = await row(new Request(`${ORIGIN}/api/audit/${signedOut.id}`), {
      params: Promise.resolve({ id: signedOut.id }),
    });
    expect((await opened.json()).row).toMatchObject({ id: signedOut.id, before: null, after: null, records: [] });
    // A page at a time, by number or size; the address's other filters reach the search.
    const paged = await (await get("?size=1&page=1&view=sign_ins&q=read_only&type=x&record=y&request=z")).json();
    expect(paged).toMatchObject({ size: 1, total: 0 });
  });

  it("refuses staff whose role can't read it, and bad filters", async () => {
    await signInAs("support");
    expect((await get()).status).toBe(403);
    expect((await row(new Request(`${ORIGIN}/api/audit/x`), { params: Promise.resolve({ id: "x" }) })).status).toBe(
      403,
    );
    jar.clear();
    await signInAs("super_admin");
    const bad = await get("?business=nope");
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.field).toBe("business");
  });
});
