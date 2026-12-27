// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useLater, useLaterState } from "./use-later";

const later = <T,>() => {
  let settle!: (v: T) => void;
  let fail!: (e: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
};

describe("a value on its way", () => {
  it("is empty until it lands, then itself", async () => {
    const feeds = later<string[]>();
    const { result } = renderHook(() => useLater(feeds.promise, []));
    expect(result.current).toEqual([]);
    await act(async () => feeds.settle(["Grower mash"]));
    expect(result.current).toEqual(["Grower mash"]);
  });

  it("is a plain value at once", () => {
    expect(renderHook(() => useLater(["Starter"], [])).result.current).toEqual(["Starter"]);
  });

  it("stays empty when it fails, and follows a new one", async () => {
    const first = later<string[]>();
    const { result, rerender } = renderHook(({ v }) => useLater(v, []), { initialProps: { v: first.promise } });
    await act(async () => first.fail(new Error("away")));
    expect(result.current).toEqual([]);
    const second = later<string[]>();
    rerender({ v: second.promise });
    await act(async () => second.settle(["Finisher"]));
    expect(result.current).toEqual(["Finisher"]);
  });
});

describe("where a value on its way stands", () => {
  it("waits, then lands, or fails with why", async () => {
    const costs = later<number>();
    const { result } = renderHook(() => useLaterState(costs.promise));
    expect(result.current).toEqual({ state: "waiting" });
    await act(async () => costs.settle(4_200));
    expect(result.current).toEqual({ state: "landed", value: 4_200 });

    const broken = later<number>();
    const failing = renderHook(() => useLaterState(broken.promise));
    const error = new Error("away");
    await act(async () => broken.fail(error));
    expect(failing.result.current).toEqual({ state: "failed", error });
    expect(renderHook(() => useLaterState(7)).result.current).toEqual({ state: "landed", value: 7 });
  });
});
