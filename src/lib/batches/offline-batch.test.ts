// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as placeRoute } from "@/app/api/batches/route";
import { POST as closeRoute } from "@/app/api/batches/[id]/close/route";
import { POST as logRoute } from "@/app/api/logs/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { batchesOnPhone, goneOnPhone, NEW_BATCH, onPhoneWords } from "@/lib/batches/on-phone";
import { getBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { newObjectId } from "@/lib/offline/object-id";
import { flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { FEATURE_KEYS } from "@/lib/plans/features";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { DailyLogModel } from "@/models/daily-log";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Batches with no signal (18.4): a batch placed on the phone gets its id there, so its day's log and
 * its closing can be saved after it; on sending, the server gives it its code and the log and close
 * land on it. Refused (the plan has no room), what waits on it is held, never lost.
 */
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const TODAY = new Date().toISOString().slice(0, 10);
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

/** The phone's fetches, answered by the app's own routes. */
function server() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const request = new Request(`https://app.fowlex.com${url}`, {
        method: init.method,
        headers: init.headers,
        body: init.body,
      });
      const close = /^\/api\/batches\/([^/]+)\/close$/.exec(url);
      if (close) return closeRoute(request, { params: Promise.resolve({ id: close[1] }) });
      if (url === "/api/batches") return placeRoute(request);
      if (url === "/api/logs") return logRoute(request);
      return new Response("{}", { status: 404 });
    }),
  );
}

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  session.user = owner;
  const house = await createHouse(owner, { name: "House 2", capacity: 1000 });
  setOutboxOwner({ accountId: owner.accountId, businessId: owner.businessId, farmId: owner.farmId });
  return { owner, house };
}

const place = (houseId: string, id: string) => ({
  id,
  type: "broiler",
  houseId,
  placedOn: TODAY,
  breed: "Ross 308",
  delivered: 100,
  deadOnArrival: 0,
  freeExtras: 0,
  pricePerChickKobo: 85_000,
  supplierName: "Zartech",
  ageAtPlacementDays: 0,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  notes: "",
  chicksPaidBy: "cash",
  confirm: false,
});

beforeEach(() => {
  newPhone({ indexedDB: false });
  session.user = null;
  server();
});

describe("a batch made offline, used offline", () => {
  it("is placed, logged and closed on the phone; sent, it gets its code and the log and close land on it", async () => {
    const { owner, house } = await farm();
    setOnline(false);
    const id = newObjectId();
    await sendOrKeep("/api/batches", place(house.id, id), {
      requestId: "bat-0001-abcd",
      label: "100 chicks in House 2",
    });

    // Shown as waiting, with its number to come.
    const [waiting] = batchesOnPhone((await keptFor(owner)).queued, [{ id: house.id, name: "House 2" }], TODAY);
    expect(waiting).toMatchObject({
      id,
      code: NEW_BATCH,
      houseName: "House 2",
      placed: 100,
      liveBirds: 100,
      queued: "bat-0001-abcd",
    });
    expect(onPhoneWords(waiting, TODAY)).toBe("New batch, House 2, placed today (number when it sends)");

    // Its day's log: every bird accounted for (sold off the books here as culls, to close).
    await sendOrKeep(
      "/api/logs",
      { batchId: id, date: TODAY, endDate: null, deaths: 2, culls: 98, entry: "simple" },
      {
        requestId: "log-0001-abcd",
        label: "New batch, today",
        after: [{ requestId: "bat-0001-abcd", field: "batchId" }],
      },
    );
    expect(goneOnPhone((await keptFor(owner)).queued, id)).toBe(100);
    await sendOrKeep(
      `/api/batches/${id}/close`,
      { closedOn: TODAY, version: 0 },
      {
        requestId: "cls-0001-abcd",
        label: "Close New batch",
        after: [
          { requestId: "bat-0001-abcd", field: "batchId" },
          { requestId: "log-0001-abcd", field: "batchId" },
        ],
      },
    );

    setOnline(true);
    await flushOutbox();
    expect(await keptFor(owner)).toEqual({ queued: [], failed: [] });
    const batch = await getBatch(owner.farmId, id, TODAY);
    expect(batch?.code).toMatch(/^B-\d{4}-01$/);
    expect(batch?.status).toBe("closed");
    expect(await DailyLogModel.countDocuments({ batchId: id })).toBe(1);

    // Sent again (the answer was lost): the same batch, never a second.
    const again = await placeRoute(
      new Request("https://app.fowlex.com/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...place(house.id, id), requestId: "bat-0002-abcd" }),
      }),
    );
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe(id);
  });

  it("refused for the plan's limit, says so plainly and holds the log waiting on it", async () => {
    const { owner, house } = await farm();
    const plan = await createPlan({
      name: "Starter",
      monthlyKobo: 2_500_000,
      yearlyKobo: 25_000_000,
      farmsIncluded: 1,
      extraFarmKobo: null,
      limits: { team: 5, houses: 10, active_batches: 0 },
      trial: { on: false },
      features: FEATURE_KEYS,
      isDefault: true,
    });
    await assignPlan(owner.businessId, plan.id);
    setOnline(false);
    const id = newObjectId();
    await sendOrKeep("/api/batches", place(house.id, id), {
      requestId: "bat-0003-abcd",
      label: "100 chicks in House 2",
    });
    await sendOrKeep(
      "/api/logs",
      { batchId: id, date: TODAY, endDate: null, deaths: 1, entry: "simple" },
      {
        requestId: "log-0003-abcd",
        label: "New batch, today",
        after: [{ requestId: "bat-0003-abcd", field: "batchId" }],
      },
    );
    setOnline(true);
    await flushOutbox();
    const kept = await keptFor(owner);
    expect(kept.failed).toMatchObject([{ requestId: "bat-0003-abcd", code: "limit_reached" }]);
    expect(kept.queued).toMatchObject([{ requestId: "log-0003-abcd" }]);
    expect(await DailyLogModel.countDocuments({ batchId: id })).toBe(0);
  });

  it("says what the server asked to check, and sends it anyway when told", async () => {
    const { owner, house } = await farm();
    setOnline(false);
    // Over the house's room: the server asks first.
    await sendOrKeep(
      "/api/batches",
      { ...place(house.id, newObjectId()), delivered: 5000 },
      { requestId: "bat-0004-abcd", label: "5,000 chicks in House 2" },
    );
    setOnline(true);
    await flushOutbox();
    const [refused] = (await keptFor(owner)).failed;
    expect(refused.code).toBe("needs_confirmation");
    const { refusalOf } = await import("@/lib/offline/refusals");
    const words = refusalOf(refused);
    expect(words.actions).toEqual(["send-anyway", "discard"]);
    expect(words.detail).toMatch(/Send it anyway, or throw it away\.$/);
    const { retry } = await import("@/lib/offline/outbox");
    retry(refused.requestId, { ...refused.body, confirm: true });
    await vi.waitFor(async () => expect(await keptFor(owner)).toEqual({ queued: [], failed: [] }));
  });
});
