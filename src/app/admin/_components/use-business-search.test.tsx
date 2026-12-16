// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useBusinessSearch } from "./use-business-search";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Probe({ q, on = true }: { q: string; on?: boolean }) {
  const found = useBusinessSearch(q, { on });
  return <p>{found.map((f) => f.name).join(", ") || "none"}</p>;
}

describe("finding a business by what's typed", () => {
  it("never shows what was found for earlier text, so a quick click can't pick the wrong business", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        const q = new URL(path, "http://x").searchParams.get("q");
        const rows =
          q === "fowlex"
            ? [{ id: "f", name: "Fowlex Farms" }]
            : q === "sun"
              ? [{ id: "s", name: "Sunrise Poultry" }]
              : [];
        return new Response(JSON.stringify({ businesses: rows }));
      }),
    );
    const { rerender } = render(<Probe q="fowlex" />);
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(screen.getByText("Fowlex Farms")).toBeTruthy();

    // Typing something else: Fowlex Farms is gone at once, before the new answer comes.
    rerender(<Probe q="sun" />);
    expect(screen.getByText("none")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(screen.getByText("Sunrise Poultry")).toBeTruthy();

    // Nothing typed, or switched off: nothing.
    rerender(<Probe q="  " />);
    expect(screen.getByText("none")).toBeTruthy();
    rerender(<Probe q="sun" on={false} />);
    expect(screen.getByText("none")).toBeTruthy();
  });

  it("finds nothing when the search fails", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    render(<Probe q="x" />);
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(screen.getByText("none")).toBeTruthy();
  });
});
