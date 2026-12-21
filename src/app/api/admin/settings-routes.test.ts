import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as testEmail } from "./settings/email/test/route";
import { GET } from "./settings/route";
import { PATCH as saveSection } from "./settings/sections/[section]/route";
import { PATCH as saveContacts } from "./settings/support/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { PLATFORM_DEFAULTS, platformSettings } from "@/lib/billing/platform";
import { createBusiness } from "@/lib/businesses/service";
import { outbox } from "@/lib/email";
import { pausedFeatures } from "@/lib/plans/paused";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { AdminAuditModel } from "@/models/admin-audit";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
// The pricing page reads the plans afresh after each save (src/lib/site/pricing.ts).
const pricingChanged = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/site/pricing", () => ({ pricingChanged }));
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
    expect(pricingChanged).not.toHaveBeenCalled();
    const saved = await (await section("company", { values: COMPANY, reason: "We registered the company" })).json();
    // VAT is on the pricing page: it reads it afresh.
    expect(pricingChanged).toHaveBeenCalledOnce();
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

  it("Features: every switch with its reach; pausing and resuming, each with a reason, audited and in the history", async () => {
    await signInAs("super_admin", "Tunde");
    // No plans yet: every business has every feature.
    const [a, b, c] = await Promise.all(
      ["Ada Farms", "Bola Farms", "Closed Farms"].map((name) => createBusiness({ name })),
    );
    await asPlatform(() => BusinessModel.updateOne({ _id: c._id }, { status: "closed" }));
    let o = await overview();
    expect(o.features.values).toMatchObject({ payroll: true, market: true });
    expect(o.features.rows.find((r: { key: string }) => r.key === "payroll")).toMatchObject({
      group: "plans",
      label: "Payroll",
      plans: [],
      businesses: 2,
      everyone: true,
    });

    const plan = { monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, farmsIncluded: 1, extraFarmKobo: null, limits: {} };
    const growth = await createPlan({ ...plan, name: "Growth", features: ["payroll"] });
    const pro = await createPlan({ ...plan, name: "Pro", monthlyKobo: 9_000_000, features: ["payroll", "hatchery"] });
    await createPlan({ ...plan, name: "Starter", monthlyKobo: 1_000_000, features: [], isDefault: true });
    await assignPlan(String(a._id), growth.id);
    await assignPlan(String(b._id), pro.id);
    o = await overview();
    const row = (key: string) => o.features.rows.find((r: { key: string }) => r.key === key);
    expect(row("payroll")).toMatchObject({ plans: ["Growth", "Pro"], businesses: 2, everyone: false });
    expect(row("hatchery")).toMatchObject({ plans: ["Pro"], businesses: 1 });
    expect(row("analytics")).toMatchObject({ plans: [], businesses: 0 });
    expect(row("market")).toMatchObject({ group: "platform", plans: [], businesses: 2, everyone: true });
    expect(row("sales")).toBeUndefined();

    // Refused: no reason, an unknown or core key, not on or off, nothing changing.
    const features = (body: unknown) => section("features", body);
    expect(await refused(features({ values: { payroll: false }, reason: "short" }))).toMatchObject({
      status: 400,
      code: "reason_required",
    });
    for (const values of [{ sales: false }, { payroll: "off" }, null, ["payroll"]])
      expect(await refused(features({ values, reason: "Paystack transfers are failing" }))).toMatchObject({
        status: 400,
        code: "invalid",
      });
    expect(await refused(features({ values: { payroll: true }, reason: "Nothing to see here" }))).toMatchObject({
      status: 409,
      code: "nothing_to_change",
    });

    const paused = await (
      await features({ values: { payroll: false, market: false }, reason: "Paystack transfers are failing" })
    ).json();
    expect(await pausedFeatures()).toEqual(["payroll", "market"]);
    // A paused feature is no longer offered on the pricing page.
    expect(pricingChanged).toHaveBeenCalledOnce();
    expect(paused.features.values).toMatchObject({ payroll: false, market: false, hatchery: true });
    expect(paused.features.lastChanged.payroll).toMatchObject({ byName: "Tunde" });
    expect(paused.features.lastChanged.hatchery).toBeUndefined();
    expect(paused.features.history[0]).toMatchObject({
      kind: "feature_switches",
      reason: "Paystack transfers are failing",
      fields: ["payroll", "market"],
      turned: { payroll: false, market: false },
    });
    const audit = await AdminAuditModel.findOne({ kind: "feature_switches" }).lean();
    expect(audit).toMatchObject({
      action: "plans.edit",
      adminName: "Tunde",
      before: { payroll: true, market: true },
      after: { payroll: false, market: false },
    });

    await signInAs("super_admin", "Sade");
    const back = await (await features({ values: { payroll: true }, reason: "Paystack is answering again" })).json();
    expect(await pausedFeatures()).toEqual(["market"]);
    expect(back.features.lastChanged).toMatchObject({ payroll: { byName: "Sade" }, market: { byName: "Tunde" } });
    expect(back.features.history.map((h: { turned: unknown }) => h.turned)).toEqual([
      { payroll: true },
      { payroll: false, market: false },
    ]);
    // Company's history isn't Features'.
    expect(back.company.history).toEqual([]);

    // Support can't switch features.
    await signInAs("support", "Bola");
    expect((await features({ values: { market: true }, reason: "The market is ready to launch" })).status).toBe(403);
    expect(await pausedFeatures()).toEqual(["market"]);
  });

  it("is for staff who keep billing or support", async () => {
    await signInAs("read_only");
    expect((await GET()).status).toBe(403);
    expect((await testEmail()).status).toBe(403);
  });
});
