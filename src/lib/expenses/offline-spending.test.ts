// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as approveRoute } from "@/app/api/expenses/[id]/approve/route";
import { POST as expensesRoute } from "@/app/api/expenses/route";
import { POST as suppliersRoute } from "@/app/api/suppliers/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { decidedAt } from "@/lib/expenses/service/approvals";
import { expensesOnPhone } from "@/lib/expenses/on-phone";
import { expenseStep, stepOnPhone } from "@/lib/expenses/offline";
import { createExpense } from "@/lib/expenses/service";
import { createItem } from "@/lib/inventory/items";
import { stockLevels } from "@/lib/inventory/movements";
import { newObjectId } from "@/lib/offline/object-id";
import { flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { ExpenseModel } from "@/models/expense";
import { StockMovementModel } from "@/models/stock-movement";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Spending with no signal (18.7): a purchase from a supplier added on the phone, with a receipt
 * photo, is kept on the phone, photo and all; on sending the photo goes up first, the supplier
 * lands, then the purchase, its stock raised once. An approval made offline lands with who and when.
 */
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const TODAY = new Date().toISOString().slice(0, 10);
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
let uploads = 0;

/** The phone's fetches, answered by the app's own routes (the upload stands in for the file store). */
function server() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === "/api/uploads") {
        uploads++;
        return new Response(JSON.stringify({ url: "/api/uploads/receipt-1", name: "receipt.jpg" }), { status: 201 });
      }
      const request = new Request(`https://app.fowlex.com${url}`, {
        method: init.method,
        headers: init.headers,
        body: init.body,
      });
      const approve = /^\/api\/expenses\/([^/]+)\/approve$/.exec(url);
      if (approve) return approveRoute(request, { params: Promise.resolve({ id: approve[1] }) });
      if (url === "/api/expenses") return expensesRoute(request);
      if (url === "/api/suppliers") return suppliersRoute(request);
      return new Response("{}", { status: 404 });
    }),
  );
}

async function farm(role: CurrentUser["role"] = "owner") {
  const owner = actor({ email: "a@f.com", role });
  await seatActors();
  session.user = owner;
  setOutboxOwner({ accountId: owner.accountId, businessId: owner.businessId, farmId: owner.farmId });
  return owner;
}

beforeEach(() => {
  newPhone({ indexedDB: false });
  session.user = null;
  uploads = 0;
  server();
});

describe("spending with no signal", () => {
  it("lands a purchase from a new supplier with its receipt photo, and stock raised once", async () => {
    const owner = await farm();
    const feed = await createItem(owner, { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 });
    setOnline(false);
    const supplierId = newObjectId();
    await sendOrKeep(
      "/api/suppliers",
      { id: supplierId, name: "Feed mill", phone: "" },
      { requestId: "sup-0001-abcd", label: "Feed mill", adds: { kind: "supplier", name: "Feed mill" } },
    );
    const photo = new File([new Uint8Array([1, 2, 3])], "receipt.jpg", { type: "image/jpeg" });
    await sendOrKeep(
      "/api/expenses",
      {
        date: TODAY,
        supplierId,
        payeeName: "",
        payeeBank: null,
        lines: [{ itemId: feed.id, quantity: 4, totalKobo: 4_000_000 }],
        deliveryKobo: 0,
        method: "cash",
        notes: "",
        receipt: null,
      },
      {
        requestId: "exp-0001-abcd",
        label: "Spent ₦40,000 on Starter feed",
        files: [{ field: "receipt", file: photo }],
        after: [{ requestId: "sup-0001-abcd", field: "supplierId" }],
      },
    );
    // Listed while it waits, its number to come, the photo kept with it.
    expect(expensesOnPhone((await keptFor(owner)).queued)).toEqual([
      { requestId: "exp-0001-abcd", label: "Spent ₦40,000 on Starter feed", amountKobo: 4_000_000, receipt: true },
    ]);
    expect(uploads).toBe(0);

    setOnline(true);
    await flushOutbox();
    expect(await keptFor(owner)).toEqual({ queued: [], failed: [] });
    expect(uploads).toBe(1);
    const [expense] = await ExpenseModel.find({ businessId: owner.businessId }).lean();
    expect(expense.receipt).toMatchObject({ url: "/api/uploads/receipt-1", name: "receipt.jpg" });
    expect(String(expense.supplierId)).toBe(supplierId);
    expect(expense.number).toMatch(/^EXP-\d{4}-\d+$/);
    expect((await stockLevels(owner.farmId)).get(feed.id)?.onHand).toBe(4);

    // Sent again (the answer was lost): the same purchase, its stock raised once.
    const again = await expensesRoute(
      new Request("https://app.fowlex.com/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...expense, requestId: "exp-0001-abcd" }),
      }),
    );
    expect(again.status).toBe(200);
    expect(await ExpenseModel.countDocuments({ businessId: owner.businessId })).toBe(1);
    expect(await StockMovementModel.countDocuments({ farmId: owner.farmId, type: "purchase" })).toBe(1);
  });

  it("lands an approval made offline with who approved and when", async () => {
    const owner = await farm();
    const manager = { ...owner, id: actor({ farmId: owner.farmId }).id, role: "manager" as const };
    const { expense } = await createExpense(manager, {
      date: TODAY,
      category: "transport",
      amountKobo: 50_000_000,
      description: "Truck hire",
      method: "later",
      lines: [],
    });
    expect(expense.approval).toBe("pending");
    setOnline(false);
    const decided = Date.now();
    const kept = await expenseStep(expense, "approve");
    expect(kept).toEqual({ queued: true });
    expect(stepOnPhone(expense, "approve")).toBe(
      `${expense.number} approved on this phone. It sends by itself when you're online.`,
    );
    setOnline(true);
    await flushOutbox();
    const saved = await ExpenseModel.findById(expense.id).lean();
    expect(saved?.approval).toBe("approved");
    expect(String(saved?.decidedBy)).toBe(owner.id);
    // When it was decided on the phone, not when it arrived.
    expect(Math.abs(saved!.decidedAt!.getTime() - decided)).toBeLessThan(5_000);
  });

  it("takes a decision's time from the phone only when it makes sense", () => {
    const now = new Date("2026-12-27T12:00:00Z");
    expect(decidedAt("2026-12-27T09:00:00Z", now).toISOString()).toBe("2026-12-27T09:00:00.000Z");
    expect(decidedAt("2027-01-01T00:00:00Z", now)).toBe(now);
    expect(decidedAt("2026-10-01T00:00:00Z", now)).toBe(now);
    expect(decidedAt("not a time", now)).toBe(now);
    expect(decidedAt(undefined, now)).toBe(now);
    expect(decidedAt("2026-12-27T12:00:30Z", now)).toEqual(now);
  });
});
