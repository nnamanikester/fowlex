// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pageIn, useAddress, useLoaded, useSearchBox } from "./use-paged";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/list",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  nav.query = "";
  nav.replace.mockReset();
});

describe("a list's page and filters in the address", () => {
  it("reads the page, from 1, whatever's there", () => {
    expect(pageIn(new URLSearchParams("page=3"))).toBe(3);
    expect(pageIn(new URLSearchParams("page=-2"))).toBe(1);
    expect(pageIn(new URLSearchParams("page=x"))).toBe(1);
    expect(pageIn(new URLSearchParams("ownPage=2.7"), "ownPage")).toBe(2);
  });

  it("changes some of the address, leaving out what's empty and page 1", () => {
    nav.query = "tab=fees&q=feed&failedPage=4";
    const { result } = renderHook(() => useAddress());
    act(() => result.current.go({ failedPage: 1, q: "", kind: "export", status: null, page: 2 }));
    expect(nav.replace).toHaveBeenLastCalledWith("/list?tab=fees&kind=export&page=2", { scroll: false });
    act(() => result.current.go({ tab: undefined, q: undefined, failedPage: undefined }));
    expect(nav.replace).toHaveBeenLastCalledWith("/list", { scroll: false });
  });
});

describe("what a list's address answers", () => {
  it("keeps the last answer while the next loads, reloads, and says what went wrong", async () => {
    let fail = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        fail
          ? new Response(JSON.stringify({ error: { code: "x", message: "Down." } }), { status: 500 })
          : new Response(JSON.stringify({ path })),
      ),
    );
    const { result, rerender } = renderHook(({ url }) => useLoaded<{ path: string }>(url), {
      initialProps: { url: "/api/x?page=1" },
    });
    await waitFor(() => expect(result.current.data).toEqual({ path: "/api/x?page=1" }));
    rerender({ url: "/api/x?page=2" });
    expect(result.current.stale).toBe(true);
    await waitFor(() => expect(result.current.data).toEqual({ path: "/api/x?page=2" }));
    expect(result.current.stale).toBe(false);
    fail = true;
    await act(() => result.current.reload());
    expect(result.current.failure?.message).toBe("Down.");
    fail = false;
    await act(() => result.current.reload());
    expect(result.current.failure).toBeNull();
    fail = true;
    rerender({ url: "/api/x?page=3" });
    await waitFor(() => expect(result.current.failure?.message).toBe("Down."));
  });

  it("sends a search once typing stops, and not when it's what's there", () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const { result } = renderHook(() => useSearchBox("feed", send));
    act(() => result.current[1]("feed "));
    act(() => vi.advanceTimersByTime(400));
    expect(send).not.toHaveBeenCalled();
    act(() => result.current[1]("fe"));
    act(() => result.current[1]("fee"));
    act(() => vi.advanceTimersByTime(299));
    expect(send).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(send).toHaveBeenCalledExactlyOnceWith("fee");
  });
});
