import { describe, expect, it } from "vitest";

import {
  mongoSort,
  oneParam,
  PAGE_MAX,
  pageAsk,
  pageParam,
  pagedOf,
  pageOfQuery,
  skipOf,
  sortAsk,
  sortParam,
} from "./paging";

const ask = (query: string, size?: number) => pageAsk(new URLSearchParams(query), size ? { size } : undefined);

describe("paging", () => {
  it("reads the page and size asked for, or the first page of the usual size", () => {
    expect(ask("")).toEqual({ page: 1, size: 50 });
    expect(ask("", 25)).toEqual({ page: 1, size: 25 });
    expect(ask("page=3&size=20")).toEqual({ page: 3, size: 20 });
    expect(ask("page= 2 &size=")).toEqual({ page: 2, size: 50 });
    expect(ask("", 5000)).toEqual({ page: 1, size: PAGE_MAX });
    expect(ask(`size=${PAGE_MAX}`)).toEqual({ page: 1, size: PAGE_MAX });
  });

  it("refuses a page or size that can't be, on its field", () => {
    for (const [query, field] of [
      ["page=0", "page"],
      ["page=-1", "page"],
      ["page=1.5", "page"],
      ["page=two", "page"],
      ["size=0", "size"],
      [`size=${PAGE_MAX + 1}`, "size"],
    ])
      expect(() => ask(query)).toThrow(expect.objectContaining({ status: 400, field }));
  });

  it("skips the pages before, and answers a page with its total", () => {
    expect(skipOf({ page: 1, size: 50 })).toBe(0);
    expect(skipOf({ page: 4, size: 25 })).toBe(75);
    expect(pagedOf(["a", "b"], 12, { page: 2, size: 2 })).toEqual({ rows: ["a", "b"], total: 12, page: 2, size: 2 });
  });

  it("reads a screen's page and filters from its address, never refusing", () => {
    expect(oneParam("paid")).toBe("paid");
    expect(oneParam(["a", "b"])).toBe("a");
    expect(oneParam("")).toBeUndefined();
    expect(oneParam(undefined)).toBeUndefined();
    expect(pageParam("3")).toBe(3);
    expect(pageParam(["2", "5"])).toBe(2);
    for (const bad of [undefined, "", "0", "-2", "1.5", "two", "9999999"]) expect(pageParam(bad)).toBe(1);
  });

  const SORTABLE = ["number", "total"] as const;
  it("reads the order asked for, refusing a column the list can't sort by, on its field", () => {
    const sort = (query: string) => sortAsk(new URLSearchParams(query), SORTABLE);
    expect(sort("")).toBeUndefined();
    expect(sort("dir=desc")).toBeUndefined();
    expect(sort("sort=total")).toEqual({ sort: "total", dir: 1 });
    expect(sort("sort=total&dir=asc")).toEqual({ sort: "total", dir: 1 });
    expect(sort("sort=number&dir=desc")).toEqual({ sort: "number", dir: -1 });
    expect(() => sort("sort=balance")).toThrow(expect.objectContaining({ status: 400, field: "sort" }));
    expect(() => sort("sort=total&dir=up")).toThrow(expect.objectContaining({ status: 400, field: "dir" }));
  });

  it("reads a screen's order from its address, never refusing", () => {
    expect(sortParam("total", "desc", SORTABLE)).toEqual({ sort: "total", dir: -1 });
    expect(sortParam(["number"], undefined, SORTABLE)).toEqual({ sort: "number", dir: 1 });
    expect(sortParam("balance", "desc", SORTABLE)).toBeUndefined();
    expect(sortParam(undefined, "desc", SORTABLE)).toBeUndefined();
  });

  it("orders by the column's fields then _id the same way, or the list's own order", () => {
    const fields = { number: "number", total: ["totalKobo", "number"] };
    expect(mongoSort(undefined, fields, { issueDate: -1, _id: -1 })).toEqual({ issueDate: -1, _id: -1 });
    expect(mongoSort({ sort: "number", dir: 1 }, fields, { _id: -1 })).toEqual({ number: 1, _id: 1 });
    expect(Object.entries(mongoSort({ sort: "total", dir: -1 }, fields, { _id: -1 }))).toEqual([
      ["totalKobo", -1],
      ["number", -1],
      ["_id", -1],
    ]);
  });
});

describe("a screen's page from its address", () => {
  it("reads its own key, and is the first page when it can't be", () => {
    expect(pageOfQuery({})).toEqual({ page: 1, size: 50 });
    expect(pageOfQuery({ page: "3" }, { size: 20 })).toEqual({ page: 3, size: 20 });
    expect(pageOfQuery({ counts: ["2", "5"] }, { key: "counts" })).toEqual({ page: 2, size: 50 });
    for (const page of ["0", "-1", "1.5", "two", "9999999"]) expect(pageOfQuery({ page }).page).toBe(1);
    expect(pageOfQuery({}, { size: 5000 }).size).toBe(PAGE_MAX);
  });
});
