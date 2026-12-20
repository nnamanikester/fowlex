import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as testEmail } from "./settings/email/test/route";
import { GET } from "./settings/route";
import { PATCH as saveSection } from "./settings/sections/[section]/route";
import { PATCH as saveContacts } from "./settings/support/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { PLATFORM_DEFAULTS, platformSettings } from "@/lib/billing/platform";
import { outbox } from "@/lib/email";
import { AdminAuditModel } from "@/models/admin-audit";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  outbox().length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const req = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/api/settings", {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const section = (name: string, body: unknown) =>
  saveSection(req("PATCH", body), { params: Promise.resolve({ section: name }) });
const overview = async () => (await GET()).json();
const refused = async (r: Promise<Response>) => {
  const res = await r;
  return { status: res.status, ...(await res.json()).error };
};

let people = 0;
async function signInAs(role: AdminRole, name = "Sade Admin") {
  const user = await makePlatformUser({ role, name, email: `${role}${++people}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

const COMPANY = {
  vatOn: true,
  vatRate: 7.5,
  companyName: "Fowlex Technologies Ltd",
  address: "12 Allen Avenue, Ikeja",
  taxNumber: "12345678-0001",
};

describe("Settings (the settings redo)", () => {
  it("reads each section with the defaults until saved, and what this staff member may change", async () => {
    await signInAs("super_admin");
    const o = await overview();
    expect(o.can).toEqual({ billing: true, support: true });
    expect(o.company.values).toEqual({ companyName: "Fowlex", address: "", taxNumber: "", vatOn: true, vatRate: 7.5 });
    expect(o.billing.values).toEqual({ graceDays: 7, retryDays: [1, 3, 5], retentionDays: 365 });
    expect(o.support).toMatchObject({
      contacts: { whatsapp: "", email: "" },
      targets: { urgent: 1 },
      macros: 0,
      history: [],
    });
    expect(o.email).toMatchObject({ from: "Fowlex <hello@fowlex.com>", replyTo: "", sending: false });
    expect(o.security).toEqual({ idleMinutes: 30, rememberDays: 30 });
    expect(await platformSettings()).toEqual(PLATFORM_DEFAULTS);
  });

  it("saves Company and tax, and Billing, each on its own, with a reason; each value says who changed it last", async () => {
    await signInAs("super_admin", "Sade");
    expect(await refused(section("company", { values: COMPANY, reason: "x" }))).toMatchObject({
      code: "reason_required",
    });
    expect(
      await refused(section("company", { values: { ...COMPANY, vatRate: 101 }, reason: "New registration" })),
    ).toMatchObject({ field: "vatRate" });
    expect(
      await refused(section("company", { values: { companyName: "Fowlex" }, reason: "No real change" })),
    ).toMatchObject({ status: 409, code: "nothing_to_change" });
    const saved = await (await section("company", { values: COMPANY, reason: "We registered the company" })).json();
    expect(saved.company.values).toEqual(COMPANY);
    expect(saved.company.lastChanged).toMatchObject({
      companyName: { byName: "Sade" },
      address: { byName: "Sade" },
      taxNumber: { byName: "Sade" },
    });
    expect(saved.company.lastChanged.vatRate).toBeUndefined();
    expect(saved.company.history).toMatchObject([
      { byName: "Sade", reason: "We registered the company", fields: ["companyName", "address", "taxNumber"] },
    ]);
    // Billing's values stayed as they were.
    expect(saved.billing.values).toEqual({ graceDays: 7, retryDays: [1, 3, 5], retentionDays: 365 });

    jar.clear();
    await signInAs("super_admin", "Tunde");
    for (const [retryDays] of [[[]], [[1, 1]], [[0]], [[1, 3, 5, 7, 9]], [[1, 20]], ["1,3"]] as const)
      expect(await refused(section("billing", { values: { retryDays }, reason: "Gentler retries" }))).toMatchObject({
        field: "retryDays",
      });
    const billing = await (
      await section("billing", { values: { graceDays: 10, retryDays: [2, 4] }, reason: "Gentler retries for farms" })
    ).json();
    expect(billing.billing.values).toEqual({ graceDays: 10, retryDays: [2, 4], retentionDays: 365 });
    expect(billing.billing.lastChanged).toMatchObject({
      graceDays: { byName: "Tunde" },
      retryDays: { byName: "Tunde" },
    });
    expect(billing.company.lastChanged.companyName.byName).toBe("Sade");
    expect((await platformSettings()).retryDays).toEqual([2, 4]);
    const kinds = (await AdminAuditModel.find({ action: "plans.edit" }).sort({ at: 1 }).lean()).map((a) => a.kind);
    expect(kinds).toEqual(["company_tax", "billing_rules"]);
    expect((await saveSection(req("PATCH", {}), { params: Promise.resolve({ section: "market" }) })).status).toBe(404);
  });

  it("saves support contacts with a reason, and sends a test email to the staff member", async () => {
    await signInAs("support", "Bola");
    const contacts = (body: unknown) =>
      saveContacts(new Request("https://admin.fowlex.com/x", { method: "PATCH", body: JSON.stringify(body) }));
    expect(await refused(contacts({ whatsapp: "+2348012345678", email: "" }))).toMatchObject({
      code: "reason_required",
    });
    expect(
      (await contacts({ whatsapp: "+2348012345678", email: "help@fowlex.com", reason: "Support has a line now" }))
        .status,
    ).toBe(200);
    const o = await overview();
    expect(o.can).toEqual({ billing: false, support: true });
    expect(o.support.lastChanged).toMatchObject({ whatsapp: { byName: "Bola" }, email: { byName: "Bola" } });
    expect(o.support.history[0]).toMatchObject({ kind: "contacts", reason: "Support has a line now" });

    expect(await (await testEmail()).json()).toEqual({ sentTo: expect.stringMatching(/@fowlex\.com$/) });
    expect(outbox().at(-1)).toMatchObject({ subject: "A test email from Fowlex's console" });
    expect((await section("company", { values: COMPANY, reason: "Not mine to change" })).status).toBe(403);
  });

  it("is for staff who keep billing or support", async () => {
    await signInAs("read_only");
    expect((await GET()).status).toBe(403);
    expect((await testEmail()).status).toBe(403);
  });
});
