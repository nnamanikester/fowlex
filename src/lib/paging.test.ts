import { describe, expect, it } from "vitest";

import { PAGE_MAX, pageAsk, pagedOf, pageOfQuery, skipOf } from "./paging";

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
