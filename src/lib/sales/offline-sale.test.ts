// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as addCustomer } from "@/app/api/customers/route";
import { POST as quickRoute } from "@/app/api/sales/quick/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { addDays, today as lagosToday } from "@/lib/dates";
import { createHouse } from "@/lib/houses/service";
import { newObjectId } from "@/lib/offline/object-id";
import { flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { refusalOf } from "@/lib/offline/refusals";
import { lessSoldOnPhone } from "@/lib/sales/on-phone";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Selling with no signal (18.8): a customer added on the phone and a cash sale to them land in order,
 * numbered by the server; selling more than the server has left comes back saying what's really left.
 */
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const TODAY = lagosToday();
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
      if (url === "/api/customers") return addCustomer(request);
      if (url === "/api/sales/quick") return quickRoute(request);
      return new Response("{}", { status: 404 });
    }),
  );
}

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  session.user = owner;
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: addDays(TODAY, -40),
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  setOutboxOwner({ accountId: owner.accountId, businessId: owner.businessId, farmId: owner.farmId });
  return { owner, batch };
}

const cash = (over: Record<string, unknown> = {}) => ({
  birds: 10,
  pricing: "perBird",
  priceKobo: 700_000,
  paidBy: "cash",
  ...over,
});

beforeEach(() => {
  newPhone({ indexedDB: false });
  session.user = null;
  server();
});

describe("selling with no signal", () => {
  it("lands a new customer and a cash sale to them in order, the order numbered by the server", async () => {
    const { owner, batch } = await farm();
    setOnline(false);
    const id = newObjectId();
    await sendOrKeep(
      "/api/customers",
      { id, name: "Mama Ngozi", type: "individual" },
      { requestId: "cus-0001-abcd", label: "Mama Ngozi", adds: { kind: "customer", name: "Mama Ngozi" } },
    );
    await sendOrKeep("/api/sales/quick", cash({ customerId: id }), {
      requestId: "sal-0001-abcd",
      label: "Sold 10 birds, paid in cash",
      after: [{ requestId: "cus-0001-abcd", field: "customerId" }],
    });
    // On the phone, the ten come off what's for sale at once, as "about".
    const left = lessSoldOnPhone(
      [{ id: batch.id, free: 100 }],
      { trays: 0, chicks: 0 },
      (await keptFor(owner)).queued,
      TODAY,
    );
    expect(left).toMatchObject({ batches: [{ id: batch.id, free: 90 }], about: true });

    setOnline(true);
    await flushOutbox();
    expect(await keptFor(owner)).toEqual({ queued: [], failed: [] });
    const orders = await SalesOrderModel.find({ businessId: owner.businessId }).lean();
    expect(orders).toHaveLength(1);
    expect(String(orders[0].customerId)).toBe(id);
    expect(orders[0].number).toMatch(/^[A-Z]+-\d{4}-\d+$/);
  });

  it("comes back saying what's really left when the server has fewer birds", async () => {
    const { owner } = await farm();
    setOnline(false);
    await sendOrKeep("/api/sales/quick", cash({ birds: 150 }), { requestId: "sal-0002-abcd", label: "Sold 150 birds" });
    setOnline(true);
    await flushOutbox();
    const [refused] = (await keptFor(owner)).failed;
    expect(refused).toMatchObject({ code: "not_enough_birds", status: 409 });
    expect(refusalOf(refused)).toEqual({
      title: "Sold 150 birds wasn't saved",
      detail: "There are 100 birds free to sell.",
      actions: ["discard"],
    });
    expect(await SalesOrderModel.countDocuments({ businessId: owner.businessId })).toBe(0);
  });
});
