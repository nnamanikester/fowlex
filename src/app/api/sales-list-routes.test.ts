import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as ordersCsv } from "./sales/csv/route";
import { GET as listOrders } from "./sales/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { CSV_BATCH } from "@/lib/csv-stream";
import { today as lagosToday } from "@/lib/dates";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { SalesOrderModel } from "@/models/sales-order";
import { makeMember } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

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
beforeEach(() => {
  session.user = null;
});

const BASE = "https://app.fowlex.com";
const get = (path: string) => new Request(`${BASE}${path}`);
/** The file as sent, its byte-order mark kept. */
const textOf = async (response: Response) =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer());

async function signIn(role: "owner" | "staff" = "owner") {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: f._id, email: `${role}@fowlex.com`, name: "Ada", role });
  session.user = {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(f.businessId),
    farmId: String(f._id),
    name: user.name,
    email: user.email,
    role,
  };
  return session.user;
}

/** `n` orders written as the database keeps them: every third one cancelled, totals rising. */
async function orders(user: CurrentUser, n: number) {
  const businessId = new Types.ObjectId(user.businessId);
  const batchId = oid();
  await BatchModel.collection.insertOne({
    _id: batchId,
    businessId,
    farmId: new Types.ObjectId(user.farmId),
    code: "B-1",
  });
  const grill = oid();
  const walkIn = oid();
  await CustomerModel.collection.insertMany([
    { _id: grill, businessId, name: "The Grill", walkIn: false },
    { _id: walkIn, businessId, name: "Walk-in", walkIn: true },
  ]);
  const today = lagosToday();
  await SalesOrderModel.collection.insertMany(
    Array.from({ length: n }, (_, i) => ({
      businessId,
      number: `SO-${String(i + 1).padStart(5, "0")}`,
      customerId: i === 0 ? walkIn : grill,
      deliveryDate: today,
      lines: [{ batchId, birds: 10, weightGrams: 0, priceKobo: 100_000, pricing: "perBird", weighed: true }],
      eggLines: [],
      chickLines: [],
      deliveryKobo: 0,
      totalKobo: 100 * (i + 1),
      notes: "",
      status: i % 3 === 2 ? "cancelled" : "delivered",
      deliveredOn: today,
      invoiceId: null,
      source: "farm",
      contact: null,
      __v: 0,
    })),
  );
}

describe("the sales list API's order", () => {
  it("sorts every order matching by the column asked, either way", async () => {
    const user = await signIn();
    await orders(user, 5);
    const numbers = async (query: string) =>
      ((await (await listOrders(get(`/api/sales?${query}`))).json()).rows as { number: string }[]).map((o) => o.number);
    expect(await numbers("sort=total&dir=desc&size=2")).toEqual(["SO-00005", "SO-00004"]);
    expect(await numbers("sort=total&dir=desc&size=2&page=2")).toEqual(["SO-00003", "SO-00002"]);
    expect(await numbers("sort=number")).toEqual(["SO-00001", "SO-00002", "SO-00003", "SO-00004", "SO-00005"]);
    expect(await numbers("sort=status&dir=asc&status=cancelled")).toEqual(["SO-00003"]);
  });

  it("refuses a column it can't sort by or a direction that isn't one, on its field", async () => {
    await signIn();
    for (const [query, field] of [
      ["sort=customer", "sort"],
      ["sort=birds", "sort"],
      ["sort=total&dir=sideways", "dir"],
    ]) {
      const refused = await listOrders(get(`/api/sales?${query}`));
      expect(refused.status).toBe(400);
      expect((await refused.json()).error.field).toBe(field);
    }
  });
});

describe("the sales list as a CSV", () => {
  it("downloads every order the filters, search and order match, more than a page", async () => {
    const user = await signIn();
    const n = CSV_BATCH + 120;
    await orders(user, n);
    const response = await ordersCsv(get("/api/sales/csv?sort=total&dir=desc&status=delivered"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-orders.csv"');
    const lines = (await textOf(response)).trimEnd().split("\r\n");
    expect(lines[0]).toBe('﻿"Customer","Number","Delivery","Birds","Channel","Farm","Total","Status"');
    const delivered = Array.from({ length: n }, (_, i) => i).filter((i) => i % 3 !== 2);
    expect(lines).toHaveLength(1 + delivered.length);
    // Highest total first, every one delivered.
    const last = delivered.at(-1)! + 1;
    expect(lines[1]).toBe(
      `"The Grill","SO-${String(last).padStart(5, "0")}","${lagosToday()}",10,"Farm","Fowlex Farms",${last},"Delivered"`,
    );
    expect(lines.at(-1)).toContain('"Walk-in","SO-00001"');
    expect(lines.slice(1).every((l) => l.endsWith('"Delivered"'))).toBe(true);

    const searched = (await textOf(await ordersCsv(get("/api/sales/csv?q=walk")))).trimEnd().split("\r\n");
    expect(searched).toHaveLength(2);
    // The screen's period: nothing went last year.
    const old = await ordersCsv(get("/api/sales/csv?period=custom&from=2020-01-01&to=2020-01-31"));
    expect((await textOf(old)).trimEnd().split("\r\n")).toHaveLength(1);
  });

  it("refuses a sort it can't do, and anyone who can't see sales", async () => {
    await signIn();
    expect((await ordersCsv(get("/api/sales/csv?sort=customer"))).status).toBe(400);
    expect((await ordersCsv(get("/api/sales/csv?status=lost"))).status).toBe(400);
    expect((await ordersCsv(get("/api/sales/csv?channel=fax"))).status).toBe(400);
    await signIn("staff");
    expect((await ordersCsv(get("/api/sales/csv"))).status).toBe(403);
    session.user = null;
    expect((await ordersCsv(get("/api/sales/csv"))).status).toBe(401);
  });
});
