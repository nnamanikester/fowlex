import { describe, expect, it } from "vitest";

import { contractOptions, expenseOptions, FLOW_OPTIONS, invoiceOptions, optionsKind } from "./options";
import { createCustomer, setCustomerStatus } from "@/lib/customers/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

describe("what a flow opened from anywhere starts from", () => {
  it("gives billing and contracts the active customers, and the contract the usual terms", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const grill = await createCustomer(owner, {
      name: "The Grill",
      type: "restaurant",
      email: "grill@x.ng",
      termsDays: 7,
    });
    const gone = await createCustomer(owner, { name: "Old Lounge", type: "lounge" });
    await setCustomerStatus(owner, gone.id, "archived");

    expect(await invoiceOptions(owner)).toEqual({
      customers: [{ id: grill.id, name: "The Grill", email: "grill@x.ng" }],
      vatRateBps: null,
    });
    expect(await contractOptions(owner, grill.id)).toEqual({
      customers: [{ id: grill.id, name: "The Grill", termsDays: 7 }],
      templates: [],
      usual: null,
    });
  });

  it("gives Spend money the categories, the farm's lists and what the role may do", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const options = await expenseOptions(owner);
    expect(options.categories.length).toBeGreaterThan(0);
    expect(options).toMatchObject({ items: [], batches: [], hatchery: false, canWrite: true, canPay: true });
    const staff = actor({ email: "s@f.com", role: "staff", noFarm: true });
    await seatActors();
    expect(await expenseOptions(staff)).toMatchObject({ items: [], batches: [], canWrite: false });
  });

  it("knows each kind and its permission, and refuses any other", () => {
    expect(optionsKind("invoice")).toBe("invoice");
    expect(FLOW_OPTIONS.contract.permission).toBe("contract.write");
    expect(() => optionsKind("rocket")).toThrow("There's no such flow.");
  });
});
