import mongoose, { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as endFromConsole, GET as visits, POST as startVisit } from "./businesses/[id]/visit/route";
import { POST as endFromApp } from "../auth/visit/end/route";
import { GET as openVisit } from "../auth/visit/route";
import { GET as activityFeed } from "../activity/route";
import { GET as listAssets } from "../assets/route";
import { GET as listContracts } from "../contracts/route";
import { GET as listEmployees } from "../employees/route";
import { GET as listExpenses } from "../expenses/route";
import { GET as listItems } from "../inventory/items/route";
import { GET as listInvoices } from "../invoices/route";
import { GET as listLogs } from "../logs/route";
import { GET as listPayroll } from "../payroll/route";
import { GET as listRecurring } from "../recurring/route";
import { GET as listSales } from "../sales/route";
import { GET as listSuppliers } from "../suppliers/route";
import { GET as listCustomers, POST as addCustomer } from "../customers/route";
import { endVisit, VISIT_MINUTES } from "@/lib/admin/impersonate";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { getSessionUser } from "@/lib/auth/current-user";
import { SESSION_COOKIE, signVisitLink } from "@/lib/auth/jwt";
import { listActivity } from "@/lib/activity/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { AdminAuditModel } from "@/models/admin-audit";
import { CustomerModel } from "@/models/customer";
import { SupportVisitModel } from "@/models/support-visit";
import { UserModel } from "@/models/user";
import { makePlatformUser } from "@/test/admin";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
const host = vi.hoisted(() => ({ value: "admin.fowlex.com" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: host.value }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
process.env.APP_URL = "https://app.fowlex.com";
beforeEach(() => {
  jar.clear();
  host.value = "admin.fowlex.com";
});
afterEach(() => vi.useRealTimers());

const REASON = "Owner can't find last week's invoices";
const console_ = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const app = (path: string, method = "GET", body?: unknown) =>
  new Request(`https://app.fowlex.com${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}-${new Types.ObjectId()}@fowlex.com`, name: "Ada Obi" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** Harbour Birds and its owner, Chika, in the database. */
async function harbour() {
  const { actor: owner } = await seatMember(actor({ role: "owner", name: "Chika Eze", email: "chika@harbour.ng" }));
  return owner;
}

/** Starts a visit from the console, then opens its link in the app: the visit's session cookie. */
async function visit(businessId: string, body: Record<string, unknown> = {}) {
  host.value = "admin.fowlex.com";
  const res = await startVisit(console_("POST", { reason: REASON, ...body }), ctx(businessId));
  expect(res.status).toBe(201);
  const { link, visit: v } = await res.json();
  host.value = "app.fowlex.com";
  const opened = await openVisit(new Request(link));
  expect(opened.status).toBe(303);
  expect(opened.headers.get("location")).toBe("https://app.fowlex.com/");
  const cookie = opened.headers.get("set-cookie")!;
  jar.set(SESSION_COOKIE, decodeURIComponent(cookie.split(";")[0].split("=").slice(1).join("=")));
  return { link, id: v.id as string, cookie };
}

describe("looking as a business (plan step 7.4)", () => {
  it("a support visit can't save anything, ends after an hour, and the owner sees it in their activity", async () => {
    const owner = await harbour();
    await signInAs("support");
    const { cookie } = await visit(owner.businessId);
    // The session lasts as long as the visit, no longer.
    expect(cookie).toMatch(/Max-Age=(359\d|3600)/);

    // In the app, as the owner: it reads, and every change is refused.
    const seen = await getSessionUser();
    expect(seen).toMatchObject({ id: owner.id, role: "owner", visit: { byName: "Ada Obi", readOnly: true } });
    expect((await activityFeed(app("/api/activity"))).status).toBe(200);
    const before = await CustomerModel.countDocuments({ businessId: owner.businessId });
    const refused = await addCustomer(app("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("visit_read_only");
    expect(await CustomerModel.countDocuments({ businessId: owner.businessId })).toBe(before);

    // An hour later, the session is over.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + VISIT_MINUTES * 60_000 + 1000));
    expect(await getSessionUser()).toBeNull();
    expect((await activityFeed(app("/api/activity"))).status).toBe(401);
    vi.useRealTimers();

    // The owner, signed in as themselves, sees Fowlex's visit in their activity, with why.
    const items = (await listActivity(owner)).items;
    expect(items[0]).toMatchObject({
      actor: { name: "Ada Obi (Fowlex)", origin: "system", you: false },
      summary: "opened the business to help, as fowlex support",
    });
    expect(items[0].entries[0].label).toBe(`Read-only: ${REASON}`);
    // And it's in the admin audit log, as a read-only visit.
    expect(await AdminAuditModel.findOne({ action: "impersonate" }).lean()).toMatchObject({
      kind: "read",
      reason: REASON,
      adminName: "Ada Obi",
    });
  });

  it("a read-only visit across the main pages writes nothing at all", async () => {
    const owner = await harbour();
    await signInAs("support");
    await visit(owner.businessId);
    host.value = "app.fowlex.com";

    /** Every document in every collection, as it stands. */
    const snapshot = async () => {
      const db = mongoose.connection.db!;
      const out: Record<string, string> = {};
      for (const { name } of await db.listCollections().toArray())
        out[name] = JSON.stringify(await db.collection(name).find({}).sort({ _id: 1 }).toArray());
      return out;
    };
    const before = await snapshot();
    const pages: [string, () => Promise<Response>][] = [
      ["customers", () => listCustomers(app("/api/customers"))],
      ["activity", () => activityFeed(app("/api/activity"))],
      ["expenses", () => listExpenses(app("/api/expenses"))],
      ["invoices", () => listInvoices(app("/api/invoices"))],
      ["inventory", () => listItems()],
      ["employees", () => listEmployees(app("/api/employees"))],
      ["sales", () => listSales(app("/api/sales"))],
      ["suppliers", () => listSuppliers(app("/api/suppliers"))],
      ["contracts", () => listContracts(app("/api/contracts"))],
      ["recurring", () => listRecurring(app("/api/recurring"))],
      ["payroll", () => listPayroll(app("/api/payroll"))],
      ["assets", () => listAssets(app("/api/assets"))],
      ["logs", () => listLogs(app("/api/logs"))],
    ];
    for (const [name, read] of pages) expect([name, (await read()).status]).toEqual([name, 200]);
    expect(await snapshot()).toEqual(before);
  });

  it("needs a reason, and a second permission to change things", async () => {
    const owner = await harbour();
    await signInAs("support");
    expect((await startVisit(console_("POST", { reason: "short" }), ctx(owner.businessId))).status).toBe(400);
    expect((await startVisit(console_("POST", { reason: 42 }), ctx(owner.businessId))).status).toBe(400);
    expect((await startVisit(console_("POST", { reason: REASON }), ctx("not-an-id"))).status).toBe(404);
    expect((await startVisit(console_("POST", { reason: REASON, write: true }), ctx(owner.businessId))).status).toBe(
      403,
    );
    await signInAs("billing");
    expect((await startVisit(console_("POST", { reason: REASON }), ctx(owner.businessId))).status).toBe(403);
    await signInAs("super_admin");
    expect((await startVisit(console_("POST", { reason: REASON }), ctx(String(new Types.ObjectId())))).status).toBe(
      404,
    );
  });

  it("with the second permission, saves, logged as Fowlex's", async () => {
    const owner = await harbour();
    await signInAs("super_admin");
    await visit(owner.businessId, { write: true });
    expect((await getSessionUser())?.visit).toMatchObject({ readOnly: false });
    const res = await addCustomer(app("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }));
    expect(res.status).toBe(201);
    const audit = (await listActivity(owner)).items.find((i) => i.summary.includes("customer"))!;
    expect(audit.actor.name).toBe("Ada Obi (Fowlex)");
    expect(await AdminAuditModel.findOne({ action: "impersonate" }).lean()).toMatchObject({ kind: "write" });
  });

  it("opens once, ends from the app's banner or the console, and then holds nothing", async () => {
    const owner = await harbour();
    await signInAs("support");
    const { link, id } = await visit(owner.businessId);
    // The link opened it; a second click opens nothing.
    const again = await openVisit(new Request(link));
    expect(again.headers.get("location")).toBe("https://app.fowlex.com/auth/login?reason=visit_expired");
    expect((await openVisit(app("/api/auth/visit?token=nonsense"))).headers.get("location")).toMatch(
      /reason=visit_expired/,
    );
    expect((await openVisit(app("/api/auth/visit"))).headers.get("location")).toMatch(/reason=visit_expired/);
    // A session token isn't a visit link.
    expect((await openVisit(app(`/api/auth/visit?token=${jar.get(SESSION_COOKIE)}`))).headers.get("location")).toMatch(
      /reason=visit_expired/,
    );
    expect((await openVisit(app(`/api/auth/visit?token=${await signVisitLink("not-an-id")}`))).status).toBe(303);

    // Ended from the banner: the session goes, and the owner's activity says so.
    const ended = await endFromApp();
    expect(ended.status).toBe(200);
    expect(ended.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect(await getSessionUser()).toBeNull();
    expect((await endFromApp()).status).toBe(404);
    expect((await SupportVisitModel.findById(id).lean())!.endedAt).not.toBeNull();
    expect((await listActivity(owner)).items[0].summary).toBe("finished helping, as fowlex support");

    // Ended from the console: every visit still on.
    await visit(owner.businessId);
    host.value = "admin.fowlex.com";
    expect(await (await endFromConsole(console_("DELETE"), ctx(owner.businessId))).json()).toEqual({ ended: 1 });
    expect(await getSessionUser()).toBeNull();
    const list = await (await visits(console_("GET"), ctx(owner.businessId))).json();
    expect(list.visits).toHaveLength(2);
    expect(list.visits.every((v: { endedAt: string | null }) => v.endedAt)).toBe(true);
    expect((await visits(console_("GET"), ctx("nope"))).status).toBe(200);
  });

  it("opens nothing once its owner's membership or account is gone, and ends a visit once", async () => {
    const owner = await harbour();
    await signInAs("support");
    const start = async () => {
      host.value = "admin.fowlex.com";
      return (await (await startVisit(console_("POST", { reason: REASON }), ctx(owner.businessId))).json()) as {
        link: string;
        visit: { id: string };
      };
    };
    const first = await start();
    const second = await start();
    host.value = "app.fowlex.com";
    await AccountModel.deleteOne({ _id: owner.accountId });
    expect((await openVisit(new Request(first.link))).headers.get("location")).toMatch(/reason=visit_expired/);
    await UserModel.deleteOne({ _id: owner.id }).setOptions(ALL_BUSINESSES);
    expect((await openVisit(new Request(second.link))).headers.get("location")).toMatch(/reason=visit_expired/);
    expect(await endVisit(first.visit.id, "Ada")).toMatchObject({ id: first.visit.id });
    expect(await endVisit(first.visit.id, "Ada")).toBeNull();
    expect(await endVisit("nope", "Ada")).toBeNull();
  });

  it("won't look as a business with no owner", async () => {
    const { actor: staff } = await seatMember(actor({ role: "staff", email: "bola@harbour.ng" }));
    await signInAs("support");
    expect((await startVisit(console_("POST", { reason: REASON }), ctx(staff.businessId))).status).toBe(409);
  });
});
