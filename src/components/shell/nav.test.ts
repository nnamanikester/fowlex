import { describe, expect, it } from "vitest";

import { ALL_ITEMS, batchHref, NAV, navFor, pageFor } from "./nav";

const labels = (role: Parameters<typeof navFor>[0]) => navFor(role).flatMap((g) => g.items.map((i) => i.label));

describe("nav", () => {
  it("has the pages from the plan, each with its own shortcut and path", () => {
    expect(ALL_ITEMS.map((i) => i.label)).toEqual([
      "Today",
      "Overview",
      "Batches",
      "Daily log",
      "Inventory",
      "Hatchery",
      "Suppliers",
      "Customers",
      "Contracts",
      "Sales",
      "Invoices",
      "Finance",
      "Wallet",
      "Expenses",
      "Reports",
      "Forecasts",
      "People",
      "Payroll",
      "Settings",
    ]);
    // Fowlex's Paystack balance is the console's (Treasury), no farm's.
    expect(ALL_ITEMS.some((i) => i.href === "/balance")).toBe(false);
    expect(new Set(ALL_ITEMS.map((i) => i.key)).size).toBe(ALL_ITEMS.length);
    expect(new Set(ALL_ITEMS.map((i) => i.href)).size).toBe(ALL_ITEMS.length);
  });

  it("shows owners everything", () => {
    expect(labels("owner")).toHaveLength(ALL_ITEMS.length);
    expect(navFor("owner")).toHaveLength(NAV.length);
  });

  it("shows managers everything but Settings and the wallet", () => {
    expect(labels("manager")).toEqual(ALL_ITEMS.map((i) => i.label).filter((l) => l !== "Settings" && l !== "Wallet"));
    // The wallet is for owners and finance.
    expect(labels("finance")).toContain("Wallet");
    expect(labels("sales")).not.toContain("Wallet");
  });

  it("shows staff the farm and no money", () => {
    expect(labels("staff")).toEqual(["Today", "Batches", "Daily log", "Inventory", "Hatchery"]);
    expect(navFor("staff").map((g) => g.title)).toEqual(["Overview", "Farm"]);
  });

  it("shows customers nothing: they use the portal", () => {
    expect(navFor("customer")).toEqual([]);
  });

  it("names the page for the breadcrumb", () => {
    expect(pageFor("/")).toEqual({ item: expect.objectContaining({ label: "Overview" }), child: undefined });
    expect(pageFor("/batches").item?.label).toBe("Batches");
    expect(pageFor("/batches/new")).toEqual({ item: expect.objectContaining({ label: "Batches" }), child: "New" });
    expect(pageFor("/settings/users")).toEqual({
      item: expect.objectContaining({ label: "Settings" }),
      child: "Users",
    });
    expect(pageFor("/settings/billing").child).toBe("Billing");
    expect(pageFor("/settings/plan").child).toBe("Billing");
    expect(pageFor("/people/attendance").child).toBe("Attendance");
    expect(pageFor("/inventory/equipment").child).toBe("Equipment");
    expect(pageFor("/forecasts/what-if").child).toBe("What if");
    // The help centre isn't in the sidebar, but says where you are.
    expect(pageFor("/help")).toEqual({ item: expect.objectContaining({ label: "Help" }), child: undefined });
    expect(pageFor("/help/book-a-batch").child).toBe("Guide");
    expect(pageFor("/help/topics/stock").child).toBe("Topic");
    expect(pageFor("/help/contact").child).toBe("Contact");
    expect(pageFor("/help/messages").child).toBe("Your messages");
    expect(pageFor("/account")).toMatchObject({ item: { label: "My account" } });
    expect(pageFor("/expenses/check").child).toBe("Money check");
    expect(pageFor("/batches/houses")).toEqual({
      item: expect.objectContaining({ label: "Batches" }),
      child: "Houses",
    });
    expect(pageFor("/batches/houses/h1").child).toBe("House");
    expect(pageFor("/invoices/abc")).toEqual({
      item: expect.objectContaining({ label: "Invoices" }),
      child: "Details",
    });
  });
});

describe("choosing a batch in the switcher", () => {
  it("logs for it on the daily log, shows it on a batch's page on the same tab, and opens it elsewhere", () => {
    expect(batchHref("/log", "?batch=old", "b2")).toBe("/log?batch=b2");
    expect(batchHref("/batches/b1", "?tab=health", "b2")).toBe("/batches/b2?tab=health");
    expect(batchHref("/batches/b1", "", "b2")).toBe("/batches/b2");
    expect(batchHref("/batches", "", "b2")).toBe("/batches/b2");
    expect(batchHref("/sales", "?period=6m", "b2")).toBe("/batches/b2");
  });
});
