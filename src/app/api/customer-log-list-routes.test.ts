import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as customersCsv } from "./customers/csv/route";
import { GET as listCustomers } from "./customers/route";
import { GET as logsCsv } from "./logs/csv/route";
import { GET as listLogs } from "./logs/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { CustomerModel } from "@/models/customer";
import { DailyLogModel } from "@/models/daily-log";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const get = (path: string) => new Request(`https://app.fowlex.com${path}`);
/** The file as sent, its byte-order mark aside, line by line. */
const linesOf = async (response: Response) => (await response.text()).replace(/^﻿/, "").split("\r\n").filter(Boolean);
const fieldOf = async (response: Response) => (await response.json()).error.field;

async function signIn(role: CurrentUser["role"] = "owner") {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  session.user = { ...owner, role };
  return owner;
}

/** 120 customers: more than a page; every third a hotel, terms counting down. */
async function manyCustomers(businessId: string) {
  await CustomerModel.collection.insertMany(
    Array.from({ length: 120 }, (_, i) => ({
      businessId: new Types.ObjectId(businessId),
      name: `Customer ${String(i).padStart(3, "0")}`,
      type: i % 3 ? "restaurant" : "hotel",
      contactName: "",
      phone: "",
      email: "",
      address: "",
      creditLimitKobo: null,
      termsDays: 120 - i,
      notes: "",
      status: "active",
      userId: null,
      walkIn: false,
      deletedAt: null,
      __v: 0,
    })),
  );
}

describe("the customer list's order and CSV", () => {
  it("orders the API's page as asked, refusing an order it can't sort by, on its field", async () => {
    const owner = await signIn();
    await createCustomer(owner, { name: "Zed Hotel", type: "hotel", termsDays: 30 });
    await createCustomer(owner, { name: "Abuja Suya", type: "restaurant", termsDays: 7 });
    const names = async (query: string) =>
      (await (await listCustomers(get(`/api/customers?${query}`))).json()).rows.map((c: { name: string }) => c.name);
    expect(await names("sort=terms&dir=desc")).toEqual(["Zed Hotel", "Abuja Suya"]);
    expect(await names("sort=terms")).toEqual(["Abuja Suya", "Zed Hotel"]);
    expect(await names("sort=name&dir=desc")).toEqual(["Zed Hotel", "Abuja Suya"]);
    const owes = await listCustomers(get("/api/customers?sort=owes"));
    expect(owes.status).toBe(400);
    expect(await fieldOf(owes)).toBe("sort");
    const sideways = await listCustomers(get("/api/customers?sort=name&dir=sideways"));
    expect(sideways.status).toBe(400);
    expect(await fieldOf(sideways)).toBe("dir");
  });

  it("downloads every customer the screen's filters, search and order match, not just a page", async () => {
    const owner = await signIn();
    await manyCustomers(owner.businessId);
    const all = await customersCsv(get("/api/customers/csv"));
    expect(all.status).toBe(200);
    expect(all.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-customers.csv"');
    const lines = await linesOf(all);
    expect(lines[0]).toBe(
      '"Customer","Kind","Phone","Terms (days)","Bought","Orders","Average order","Days to pay","Owes","Last order"',
    );
    expect(lines).toHaveLength(121);
    expect(lines[1]).toMatch(/^"Customer 000","Hotel","",120,0,0,,,0,$/);

    // Hotels, by terms, shortest first: the screen's own address.
    const hotels = await linesOf(await customersCsv(get("/api/customers/csv?type=hotel&sort=terms&dir=asc&page=2")));
    expect(hotels).toHaveLength(41);
    expect(hotels[1]).toMatch(/^"Customer 117","Hotel"/);
    expect(hotels[40]).toMatch(/^"Customer 000","Hotel"/);
    expect(await linesOf(await customersCsv(get("/api/customers/csv?q=customer%2001")))).toHaveLength(11);
    expect(await linesOf(await customersCsv(get("/api/customers/csv?status=archived")))).toHaveLength(1);
    const owes = await customersCsv(get("/api/customers/csv?sort=owes"));
    expect(owes.status).toBe(400);
    expect(await fieldOf(owes)).toBe("sort");
  });

  it("is for those who see customers", async () => {
    expect((await customersCsv(get("/api/customers/csv"))).status).toBe(401);
    await signIn("staff");
    expect((await customersCsv(get("/api/customers/csv"))).status).toBe(403);
  });
});

describe("a batch's logs' order and CSV", () => {
  async function batchOf(owner: CurrentUser) {
    const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-11-02",
        breed: "Arbor Acres",
        delivered: 1000,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      {},
      "2026-11-26",
    );
    const start = Date.parse("2000-01-01");
    // 600 days: more than a page, and more than one batch of the download.
    await DailyLogModel.collection.insertMany(
      Array.from({ length: 600 }, (_, i) => ({
        businessId: new Types.ObjectId(owner.businessId),
        farmId: new Types.ObjectId(owner.farmId),
        batchId: new Types.ObjectId(batch.id),
        date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
        endDate: null,
        deaths: i % 7,
        sick: 0,
        culls: 0,
        feedKg: 50 + (i % 11),
        notes: "",
        supplies: [],
        eggs: null,
        deletedAt: null,
      })),
    );
    return batch.id;
  }

  it("orders the API's page as asked, refusing an order it can't sort by, on its field", async () => {
    const owner = await signIn();
    const batchId = await batchOf(owner);
    const page = async (query: string) => (await listLogs(get(`/api/logs?batchId=${batchId}&size=3&${query}`))).json();
    expect((await page("")).rows.map((l: { date: string }) => l.date)).toEqual([
      "2001-08-22",
      "2001-08-21",
      "2001-08-20",
    ]);
    expect((await page("sort=date&dir=asc")).rows.map((l: { date: string }) => l.date)).toEqual([
      "2000-01-01",
      "2000-01-02",
      "2000-01-03",
    ]);
    expect((await page("sort=deaths&dir=desc")).rows.every((l: { deaths: number }) => l.deaths === 6)).toBe(true);
    const sick = await listLogs(get(`/api/logs?batchId=${batchId}&sort=sick`));
    expect(sick.status).toBe(400);
    expect(await fieldOf(sick)).toBe("sort");
  });

  it("downloads every log of the batch in the order asked, or the day's", async () => {
    const owner = await signIn();
    const batchId = await batchOf(owner);
    const all = await logsCsv(get(`/api/logs/csv?batchId=${batchId}&sort=date&dir=asc`));
    expect(all.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-daily-logs.csv"');
    const lines = await linesOf(all);
    expect(lines[0]).toBe(
      '"Day","Last day","Deaths","Sick","Culls","Sold","Feed (kg)","Water (litres)","Weight (g)","Notes"',
    );
    expect(lines).toHaveLength(601);
    expect(lines[1]).toBe('"2000-01-01",,0,0,0,0,50,,,""');
    expect(lines[600]).toMatch(/^"2001-08-22"/);
    expect(await linesOf(await logsCsv(get(`/api/logs/csv?batchId=${batchId}&date=2000-02-01`)))).toEqual([
      lines[0],
      expect.stringMatching(/^"2000-02-01"/),
    ]);
    const bad = await logsCsv(get(`/api/logs/csv?batchId=${batchId}&date=yesterday`));
    expect(bad.status).toBe(400);
    expect(await fieldOf(bad)).toBe("date");
  });

  it("is for those who see the birds", async () => {
    expect((await logsCsv(get("/api/logs/csv?batchId=x"))).status).toBe(401);
    await signIn("customer");
    expect((await logsCsv(get("/api/logs/csv?batchId=x"))).status).toBe(403);
  });
});
