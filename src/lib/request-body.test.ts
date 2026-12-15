import { describe, expect, it } from "vitest";

import { bodyOf } from "./request-body";

const req = (body?: string) => new Request("https://app.fowlex.com/x", { method: "POST", body });

describe("a request's body", () => {
  it("is its JSON object, else nothing", async () => {
    expect(await bodyOf(req('{"a":1}'))).toEqual({ a: 1 });
    expect(await bodyOf(req("{oops"))).toEqual({});
    expect(await bodyOf(req())).toEqual({});
    expect(await bodyOf(req("[1]"))).toEqual({});
    expect(await bodyOf(req("null"))).toEqual({});
  });
});
