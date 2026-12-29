import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { EVERY_FARM, partFilter, partKey, withQuery } from "./keys";

describe("where a part's client data is kept", () => {
  it("is by business, then farm (or every farm), then the part and its arguments", () => {
    expect(partKey({ businessId: "b1", farmId: "f1" }, "orders", { page: 2 })).toEqual([
      "part",
      "b1",
      "f1",
      "orders",
      { page: 2 },
    ]);
    expect(partKey({ businessId: "b1", farmId: null }, "orders")).toEqual(["part", "b1", EVERY_FARM, "orders"]);
  });

  it("clears one part everywhere it shows in the business, and nothing else", async () => {
    const client = new QueryClient();
    const keys = [
      partKey({ businessId: "b1", farmId: "f1" }, "orders", 1),
      partKey({ businessId: "b1", farmId: null }, "orders", 2),
      partKey({ businessId: "b1", farmId: "f1" }, "customers"),
      partKey({ businessId: "b2", farmId: "f9" }, "orders", 1),
    ];
    for (const key of keys) client.setQueryData(key, "data");
    await client.invalidateQueries(partFilter({ businessId: "b1" }, "orders"));
    expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([true, true, false, false]);
  });

  it("asks a GET with only the arguments given", () => {
    expect(withQuery("/api/orders", { page: 2, q: "eggs", status: "", farm: null, open: undefined, paid: false })).toBe(
      "/api/orders?page=2&q=eggs&paid=false",
    );
    expect(withQuery("/api/orders?view=all", { page: 3 })).toBe("/api/orders?view=all&page=3");
    expect(withQuery("/api/orders")).toBe("/api/orders");
  });
});
