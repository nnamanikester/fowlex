// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CloseFlow } from "./close-flow";
import { forgetHelpLinks } from "@/components/help/help-link";
import type { BatchView } from "@/lib/batches/service";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-10";
const batch = (liveBirds: number) =>
  ({
    id: "b1",
    code: "B-2026-05",
    version: 4,
    houseName: "House 2",
    placed: 1000,
    liveBirds,
    totals: { deaths: 25, culls: 5, sold: 970 - liveBirds },
  }) as BatchView;

let sent: Record<string, unknown>[];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // "How this works" asks which guide explains the sheet.
      if (url === "/api/help/screens")
        return new Response(
          JSON.stringify({
            screens: {
              "sheet:close-batch": { slug: "follow-a-batch", title: "See how a batch is doing", summary: "" },
            },
          }),
          { status: 200 },
        );
      sent.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("closing a batch", () => {
  it("is one question: the day the house was emptied, then the sentence", async () => {
    const onClose = vi.fn();
    render(<CloseFlow batch={batch(0)} lastRecord="2026-12-05" today={TODAY} canLog onClose={onClose} />);
    expect(screen.getByRole("heading", { name: "When was the house emptied?" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    tap(/^Yesterday/);
    tap(/^Next/);
    expect(
      screen.getByText(
        "Close B-2026-05 on 9 Dec. All 1,000 birds are accounted for: 970 sold, 25 died, 5 culled. House 2 starts its rest, and the batch's logs lock.",
      ),
    ).toBeTruthy();
    tap(/^Close batch/);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent[0]).toEqual({ closedOn: "2026-12-09", version: 4, requestId: expect.any(String) });
    expect(toast.success).toHaveBeenCalledWith("B-2026-05 is closed. House 2 can rest now.");
  });

  it("opens its guide from “How this works”", async () => {
    forgetHelpLinks();
    render(<CloseFlow batch={batch(0)} lastRecord={TODAY} today={TODAY} canLog onClose={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "How this works" })).toBeTruthy();
  });

  it("doesn't ask the day when the last record is today's", () => {
    render(<CloseFlow batch={batch(0)} lastRecord={TODAY} today={TODAY} canLog onClose={vi.fn()} />);
    expect(screen.getByText(/^Close B-2026-05 today\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("stops before any question while birds aren't accounted for, with the way to log them", () => {
    render(<CloseFlow batch={batch(12)} lastRecord="2026-12-05" today={TODAY} canLog onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "12 birds aren't accounted for" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Log the missing birds" }).getAttribute("href")).toBe("/log?batch=b1");
    expect(screen.queryByRole("button", { name: /Close batch/ })).toBeNull();
  });

  it("says what the server refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "conflict", message: "Someone changed this batch." } }), {
            status: 409,
          }),
      ),
    );
    render(<CloseFlow batch={batch(0)} lastRecord={TODAY} today={TODAY} canLog onClose={vi.fn()} />);
    tap(/^Close batch/);
    expect(await screen.findByText("Someone changed this batch.")).toBeTruthy();
  });
});
