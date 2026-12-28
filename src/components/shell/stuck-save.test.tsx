// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OutboxIndicator } from "./outbox-indicator";
import { flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * A save the server asked to check first (a house with older birds in it): a question, with Send it
 * anyway and Throw it away, the latter taking what waits on it too, after saying so.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/batches",
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
let sent: { url: string; body: Record<string, unknown> }[] = [];
let answers: Response[] = [];

beforeEach(() => {
  newPhone({ indexedDB: false });
  sent = [];
  answers = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      sent.push({ url, body: JSON.parse(String(init.body ?? "{}")) });
      return answers.shift() ?? new Response("{}", { status: 201 });
    }),
  );
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const askFirst = () =>
  new Response(
    JSON.stringify({
      error: {
        code: "needs_confirmation",
        message: "Check these before going ahead.",
        details: { warnings: [{ code: "mixed_ages", message: "B-2026-01 is still in House 1." }] },
      },
    }),
    { status: 409 },
  );

async function asked() {
  setOnline(false);
  await sendOrKeep(
    "/api/batches",
    { id: "b".repeat(24), confirm: false },
    { requestId: "bat-0001-abcd", label: "Putting 300 chicks in House 1" },
  );
  await sendOrKeep(
    "/api/logs",
    { batchId: "b".repeat(24) },
    {
      requestId: "log-0001-abcd",
      label: "New batch, 27 Dec",
      after: [{ requestId: "bat-0001-abcd", field: "batchId" }],
    },
  );
  answers = [askFirst()];
  render(<OutboxIndicator />);
  setOnline(true);
  await act(() => flushOutbox());
  fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
  return within(screen.getByRole("list", { name: "Not sent" }));
}

describe("a save the server asked to check first", () => {
  it("is a question in plain words, not an error, with both answers", async () => {
    const list = await asked();
    const why = list.getByText(/^B-2026-01 is still in House 1\. Send it anyway, or throw it away\.$/);
    expect(why.className).toContain("text-fg");
    expect(why.className).not.toContain("danger");
    expect(list.getByRole("button", { name: "Send it anyway" })).toBeTruthy();
    expect(list.getByRole("button", { name: "Throw it away" })).toBeTruthy();
    // The calm amber card of a question, not the red one of a refusal.
    const card = list.getByRole("listitem");
    expect(card.dataset.tone).toBe("question");
    expect(card.className).toContain("bg-warning-subtle");
    expect(card.className).not.toContain("bg-danger-subtle");
  });

  it("keeps a real refusal red", async () => {
    setOnline(false);
    await sendOrKeep("/api/expenses", { n: 1 }, { requestId: "exp-0001-abcd", label: "Spent ₦1" });
    answers = [
      new Response(JSON.stringify({ error: { code: "closed", message: "B-2026-01 is closed." } }), { status: 409 }),
    ];
    render(<OutboxIndicator />);
    setOnline(true);
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    const card = within(screen.getByRole("list", { name: "Not sent" })).getByRole("listitem");
    expect(card.dataset.tone).toBe("refused");
    expect(card.className).toContain("bg-danger-subtle");
    expect(within(card).getByText("B-2026-01 is closed.").className).toContain("text-danger-fg");
  });

  it("sends it anyway, going ahead, and what waited on it follows", async () => {
    const list = await asked();
    fireEvent.click(list.getByRole("button", { name: "Send it anyway" }));
    await waitFor(async () => expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] }));
    expect(sent.filter((s) => s.url !== "/api/offline/choices").map((s) => [s.url, s.body.confirm])).toEqual([
      ["/api/batches", false],
      ["/api/batches", true],
      ["/api/logs", undefined],
    ]);
  });

  it("throws it away with what waits on it, after saying so, or keeps it", async () => {
    const list = await asked();
    fireEvent.click(list.getByRole("button", { name: "Throw it away" }));
    expect(
      list.getByText(
        "This throws away Putting 300 chicks in House 1, and New batch, 27 Dec waiting on it. It can't be undone.",
      ),
    ).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Keep them" }));
    expect((await keptFor(ADA)).queued).toHaveLength(1);
    fireEvent.click(list.getByRole("button", { name: "Throw it away" }));
    fireEvent.click(list.getByRole("button", { name: "Throw them away" }));
    await waitFor(async () => expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] }));
    expect(sent.filter((s) => s.url !== "/api/offline/choices").map((s) => s.url)).toEqual(["/api/batches"]);
  });
});
