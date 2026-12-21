import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CurrentUser } from "@/lib/auth/current-user";
import { actor } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

setupTestDb();

/** Two businesses. Ours signs in; every record below is theirs. */
const ours = actor({ name: "Ada" });
const theirs = actor({ name: "Bola" });

/**
 * Every route that takes a record's id (or key), and the collection that record lives in. A new
 * route of that kind belongs here, so the wall is checked for it too.
 */
const ROUTES: [route: string, collection: string][] = [
  ["advances/[id]", "advances"],
  ["assets/[id]/dispose", "assets"],
  ["assets/[id]", "assets"],
  ["batches/[id]/chicks", "batches"],
  ["batches/[id]/close", "batches"],
  ["batches/[id]/pickup", "batches"],
  ["batches/[id]/reopen", "batches"],
  ["batches/[id]", "batches"],
  ["batches/[id]/status", "batches"],
  ["collections/[id]", "collections"],
  ["contract-templates/[id]", "contracttemplates"],
  ["contracts/[id]/activate", "contracts"],
  ["contracts/[id]/end", "contracts"],
  ["contracts/[id]", "contracts"],
  ["contracts/changes/[id]", "contractchanges"],
  ["customers/[id]/invite", "customers"],
  ["customers/[id]", "customers"],
  ["customers/[id]/statement/email", "customers"],
  ["customers/[id]/statement/pdf", "customers"],
  ["customers/[id]/statement", "customers"],
  ["customers/[id]/status", "customers"],
  ["employees/[id]", "employees"],
  ["employees/[id]/status", "employees"],
  ["expense-categories/[key]", "expensecategories"],
  ["expenses/[id]/approve", "expenses"],
  ["expenses/[id]/paid", "expenses"],
  ["expenses/[id]/pay", "expenses"],
  ["expenses/[id]/payouts", "expenses"],
  ["expenses/[id]/reject", "expenses"],
  ["expenses/[id]", "expenses"],
  ["forecasts/scenarios/[id]", "scenarios"],
  ["hatchery/settings/[id]/candling", "eggsettings"],
  ["hatchery/settings/[id]/hatch-cost", "eggsettings"],
  ["hatchery/settings/[id]/hatch", "eggsettings"],
  ["hatchery/settings/[id]", "eggsettings"],
  ["hatchery/settings/[id]/transfer", "eggsettings"],
  ["health/[id]", "healthevents"],
  ["houses/[id]", "houses"],
  ["incubators/[id]", "incubators"],
  ["inventory/counts/[id]/apply", "stockcounts"],
  ["inventory/counts/[id]/discard", "stockcounts"],
  ["inventory/items/[id]", "inventoryitems"],
  ["inventory/movements/[id]", "stockmovements"],
  ["invoices/[id]/collect", "invoices"],
  ["invoices/[id]/pay-link", "invoices"],
  ["invoices/[id]/payments", "invoices"],
  ["invoices/[id]/pdf", "invoices"],
  ["invoices/[id]", "invoices"],
  ["invoices/[id]/send", "invoices"],
  ["invoices/[id]/void", "invoices"],
  ["logs/[id]", "dailylogs"],
  ["payments/[id]", "payments"],
  ["payouts/[id]/check", "payouts"],
  ["payouts/[id]/otp", "payouts"],
  ["payroll/[id]/approve", "payrollruns"],
  ["payroll/[id]/lines/[employeeId]", "payrollruns"],
  ["payroll/[id]/pay", "payrollruns"],
  ["payroll/[id]/payslips/email", "payrollruns"],
  ["payroll/[id]/payslips", "payrollruns"],
  ["payroll/[id]/reopen", "payrollruns"],
  ["payroll/[id]", "payrollruns"],
  ["recurring/[id]", "recurringexpenses"],
  ["sales/[id]/cancel", "salesorders"],
  ["sales/[id]/deliver", "salesorders"],
  ["sales/[id]", "salesorders"],
  ["suppliers/[id]", "suppliers"],
  ["uploads/[id]", "uploads"],
  ["users/[id]", "users"],
  ["users/invites/[id]/resend", "invites"],
  ["users/invites/[id]", "invites"],
];

const METHODS = ["GET", "POST", "PATCH", "DELETE"] as const;
const KEY = "their-category";

let theirId: Types.ObjectId;
let theirEmployee: Types.ObjectId;
const db = () => mongoose.connection;

beforeEach(async () => {
  session.user = null;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  theirId = new Types.ObjectId();
  theirEmployee = new Types.ObjectId();
  // One record of theirs in every collection, under the same id, looking like a live one.
  const base = {
    _id: theirId,
    businessId: new Types.ObjectId(theirs.businessId),
    farmId: new Types.ObjectId(theirs.farmId),
    deletedAt: null,
    name: "Theirs",
    status: "active",
    state: "draft",
    key: KEY,
    lines: [{ _id: new Types.ObjectId(), employeeId: theirEmployee }],
  };
  for (const name of new Set(ROUTES.map(([, c]) => c)))
    await db()
      .collection(name)
      .insertOne({ ...base });
});

const snapshot = async () =>
  JSON.stringify(
    await Promise.all([...new Set(ROUTES.map(([, c]) => c))].map((c) => db().collection(c).find({}).toArray())),
  );

describe("the wall between businesses, on every route that takes an id", () => {
  it("never finds, changes or deletes another business's record", async () => {
    session.user = ours;
    const before = await snapshot();
    const reached: string[] = [];

    for (const [route, collection] of ROUTES) {
      const file = new URL(`./${route}/route.ts`, import.meta.url).pathname;
      const mod = (await import(/* @vite-ignore */ file)) as Partial<
        Record<(typeof METHODS)[number], (request: Request, context: unknown) => Promise<Response>>
      >;
      for (const method of METHODS) {
        const handler = mod[method];
        if (!handler) continue;
        const id = collection === "expensecategories" ? KEY : String(theirId);
        const params = { id, key: id, employeeId: String(theirEmployee) };
        const request = new Request(`https://app.fowlex.com/api/${route}`, {
          method,
          body: method === "GET" ? undefined : JSON.stringify({}),
        });
        const response = await handler(request, { params: Promise.resolve(params) });
        // Not found, or refused before looking. A list of what belongs to the record may answer,
        // as long as it's empty of theirs: nothing of the record shows.
        const body = await response.text();
        const shows = body.includes(String(theirId)) || body.includes("Theirs");
        if (![400, 403, 404].includes(response.status) && (response.status >= 500 || shows))
          reached.push(`${method} ${route}: ${response.status} ${body.slice(0, 80)}`);
        // A list answers empty: a bare list, or a page of none.
        if (response.status === 200) {
          const listed = JSON.parse(body) as unknown[] | { rows: unknown[]; total: number };
          if (Array.isArray(listed)) expect(listed).toEqual([]);
          else expect(listed).toMatchObject({ rows: [], total: 0 });
        }
      }
    }

    expect(reached).toEqual([]);
    expect(await snapshot()).toBe(before);
  }, 120_000);

  it("is the same record the owner of it can reach", async () => {
    // A control: their own owner does find it, so the 404s above are the wall, not a broken record.
    session.user = theirs;
    const { GET } = await import("./customers/[id]/route");
    const response = await GET(new Request("https://app.fowlex.com/api/customers/x"), {
      params: Promise.resolve({ id: String(theirId) }),
    });
    expect(response.status).not.toBe(404);
  });
});
