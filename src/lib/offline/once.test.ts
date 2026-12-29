import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as removeCustomer, PATCH as changeCustomer } from "@/app/api/customers/[id]/route";
import { POST as addLog } from "@/app/api/logs/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer, getCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { changedOnce, requestIdOf, sentBefore } from "@/lib/offline/once";
import { REQUEST_HEADER } from "@/lib/offline/owner";
import { AppliedChangeModel } from "@/models/applied-change";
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

async function signIn() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  session.user = owner;
  return owner;
}

const send = (method: string, path: string, body: unknown, requestId?: string) =>
  new Request(`https://app.fowlex.com${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(requestId && { [REQUEST_HEADER]: requestId }) },
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("an add sent twice", () => {
  it("reads only request ids of 8 to 64 letters, digits, - and _", () => {
    expect(requestIdOf("abcd-1234_x")).toBe("abcd-1234_x");
    expect(requestIdOf("short")).toBeNull();
    expect(requestIdOf(undefined)).toBeNull();
  });

  it("finds the record the first one made, under the business or the farm, and nothing without an id", async () => {
    const owner = await signIn();
    const house = await createHouse(owner, { name: "House 1", capacity: 500 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-11-01",
        breed: "Ross 308",
        delivered: 100,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      { confirm: true },
      "2026-11-20",
    );
    const log = { batchId: batch.id, date: "2026-11-19", deaths: 1, requestId: "log-0001-abcd" };
    // Sent from the phone twice (the first answer was lost): one log.
    const first = await addLog(send("POST", "/api/logs", log));
    const again = await addLog(send("POST", "/api/logs", log));
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(await DailyLogModel.countDocuments({ farmId: owner.farmId })).toBe(1);
    expect(await sentBefore(DailyLogModel, { farmId: owner.farmId }, "log-0001-abcd")).toMatchObject({ deaths: 1 });
    expect(await sentBefore(DailyLogModel, { farmId: owner.farmId }, null)).toBeNull();
    expect(await sentBefore(DailyLogModel, { farmId: owner.farmId }, "log-0002-abcd")).toBeNull();
  });
});

describe("a change or removal sent twice", () => {
  it("is the same change: the second is answered as done, never as out of date", async () => {
    const owner = await signIn();
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge" });
    const change = { name: "The Grill Lounge", type: "lounge", version: grill.version, requestId: "chg-0001-abcd" };
    const first = await changeCustomer(
      send("PATCH", `/api/customers/${grill.id}`, change, "chg-0001-abcd"),
      params(grill.id),
    );
    expect(first.status).toBe(200);
    // The same change again: its version is out of date now, but it's the same change.
    const again = await changeCustomer(
      send("PATCH", `/api/customers/${grill.id}`, change, "chg-0001-abcd"),
      params(grill.id),
    );
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ repeated: true });
    expect((await getCustomer(owner.businessId, grill.id))?.name).toBe("The Grill Lounge");
    // Another change from that old version is a conflict, as ever.
    const other = await changeCustomer(
      send(
        "PATCH",
        `/api/customers/${grill.id}`,
        { ...change, name: "Grill", requestId: "chg-0002-abcd" },
        "chg-0002-abcd",
      ),
      params(grill.id),
    );
    expect(other.status).toBe(409);
    expect((await other.json()).error.code).toBe("stale");
  });

  it("keeps a removal removed, and remembers only what went through", async () => {
    const owner = await signIn();
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge" });
    const first = await removeCustomer(
      send("DELETE", `/api/customers/${grill.id}`, {}, "del-0001-abcd"),
      params(grill.id),
    );
    expect(first.status).toBe(204);
    const again = await removeCustomer(
      send("DELETE", `/api/customers/${grill.id}`, {}, "del-0001-abcd"),
      params(grill.id),
    );
    expect(again.status).toBe(200);
    // Refused (it's gone): nothing to remember, so it's refused again the same way.
    const missing = await removeCustomer(
      send("DELETE", `/api/customers/${grill.id}`, {}, "del-0002-abcd"),
      params(grill.id),
    );
    expect(missing.status).toBe(404);
    expect(await AppliedChangeModel.exists({ _id: "del-0002-abcd" })).toBeNull();
    const kept = await AppliedChangeModel.findById("del-0001-abcd").lean();
    expect(kept!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000);
  });

  it("takes a step (approve, deliver, close) sent twice once", async () => {
    const run = vi.fn(async () => new Response(null, { status: 204 }));
    await changedOnce(send("POST", "/x", {}, "post-0001-abcd"), run);
    const again = await changedOnce(send("POST", "/x", {}, "post-0001-abcd"), run);
    expect(run).toHaveBeenCalledOnce();
    expect(await again.json()).toEqual({ repeated: true });
  });

  it("just runs a read, or a save with no request id (or a bad one)", async () => {
    const run = vi.fn(async () => new Response(null, { status: 204 }));
    await changedOnce(null, run);
    await changedOnce(new Request("https://app.fowlex.com/x", { headers: { [REQUEST_HEADER]: "get-0001-abcd" } }), run);
    await changedOnce(send("PATCH", "/x", {}), run);
    await changedOnce(send("PATCH", "/x", {}, "bad id"), run);
    expect(run).toHaveBeenCalledTimes(4);
    expect(await AppliedChangeModel.countDocuments()).toBe(0);
  });
});
