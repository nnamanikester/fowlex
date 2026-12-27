import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "./logs/day/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { today } from "@/lib/dates";
import { createHouse } from "@/lib/houses/service";
import { actor, seatActors } from "@/test/actors";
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
beforeEach(() => {
  session.user = null;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const BASE = "https://app.fowlex.com";
const req = (method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });

describe("/api/logs/day", () => {
  it("saves the farm's day (201, sent again 200, again without opening it 409), opens it, and isn't for customers", async () => {
    const owner = actor({ role: "owner" });
    await seatActors();
    session.user = owner;
    const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
    const day = today();
    const { batch } = await createBatch(owner, {
      houseId: house.id,
      placedOn: day,
      breed: "Arbor Acres",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    });

    expect(await (await GET(req("GET", "/api/logs/day"))).json()).toEqual({ day: null });
    const body = { date: day, batches: [{ batchId: batch.id, deaths: 2 }], requestId: "route-day-0001" };
    const created = await POST(req("POST", "/api/logs/day", body));
    expect(created.status).toBe(201);
    const saved = await created.json();
    expect(saved.logs).toEqual([{ batchId: batch.id, logId: expect.any(String) }]);
    expect((await POST(req("POST", "/api/logs/day", body))).status).toBe(200);
    const again = await POST(req("POST", "/api/logs/day", { ...body, requestId: "route-day-0002" }));
    expect(again.status).toBe(409);
    expect((await again.json()).error).toMatchObject({ code: "day_logged", details: { id: saved.id, version: 0 } });
    // Opened and changed.
    const opened = await (await GET(req("GET", `/api/logs/day?date=${day}`))).json();
    expect(opened.day).toMatchObject({ id: saved.id, answers: { batches: [{ batchId: batch.id, deaths: 2 }] } });
    const changed = await POST(
      req("POST", "/api/logs/day", { date: day, batches: [], version: 0, requestId: "route-day-0003" }),
    );
    expect(changed.status).toBe(200);
    expect((await changed.json()).version).toBe(1);
    expect((await GET(req("GET", "/api/logs/day?date=soon"))).status).toBe(400);
    expect((await POST(new Request(`${BASE}/api/logs/day`, { method: "POST", body: "{oops" }))).status).toBe(400);

    session.user = actor({ role: "customer" });
    expect((await GET(req("GET", "/api/logs/day"))).status).toBe(403);
    expect((await POST(req("POST", "/api/logs/day", body))).status).toBe(403);
  });
});
