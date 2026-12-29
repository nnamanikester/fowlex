// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OutboxIndicator, sendingWords } from "./outbox-indicator";
import { type Outgoing, setOutboxOwner } from "@/lib/offline/outbox";
import { newPhone } from "@/test/outbox";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/expenses",
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const ADA = { accountId: "acc-ada", businessId: "biz-1" };
const BAYO = { accountId: "acc-bayo", businessId: "biz-2" };
const save = (n: number, label: string, who?: typeof ADA): Outgoing => ({
  requestId: `req-000${n}-abcd`,
  url: "/api/expenses",
  body: { amountKobo: n * 100 },
  label,
  savedAt: "2026-12-20T10:00:00Z",
  ...who,
});
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

beforeEach(() => {
  newPhone({ indexedDB: false });
  setOnline(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 201 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.success.mockReset();
  toast.warning.mockReset();
});

describe("what's waiting, in words", () => {
  it("agrees with how many: its own for one, their own for more", () => {
    expect(sendingWords(1, false)).toBe(
      "1 thing is saved on this phone and will send on its own when the signal is back.",
    );
    expect(sendingWords(2, false)).toBe(
      "2 things are saved on this phone and will send on their own when the signal is back.",
    );
    expect(sendingWords(1, true)).toBe("1 thing is saved on this phone and being sent.");
    expect(sendingWords(3, true)).toBe("3 things are saved on this phone and being sent.");
  });

  it("says it in the panel with no signal", async () => {
    setOutboxOwner(ADA);
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([save(1, "Spent ₦1", ADA), save(2, "Spent ₦2", ADA)]));
    render(<OutboxIndicator />);
    fireEvent.click(await screen.findByRole("button", { name: "No signal: 2 waiting to send" }));
    expect(
      screen.getByText(/2 things are saved on this phone and will send on their own when the signal is back\./),
    ).toBeTruthy();
  });
});

describe("the header's outbox", () => {
  it("counts and lists only the signed-in person's saves in this business", async () => {
    window.localStorage.setItem(
      "fowlex_outbox",
      JSON.stringify([
        save(1, "Diesel", ADA),
        save(2, "Bayo's feed", BAYO),
        save(3, "Ada elsewhere", { ...ADA, businessId: "biz-2" }),
      ]),
    );
    render(<OutboxIndicator />);
    act(() => setOutboxOwner(ADA));
    fireEvent.click(await screen.findByRole("button", { name: "No signal: 1 waiting to send" }));
    const list = screen.getByRole("list", { name: "Waiting to send" });
    expect(list.textContent).toBe("Diesel");
    expect(screen.queryByText("Bayo's feed")).toBeNull();
  });

  it("switching business shows that business's saves", async () => {
    window.localStorage.setItem(
      "fowlex_outbox",
      JSON.stringify([
        save(1, "Diesel", ADA),
        save(2, "Rent", { ...ADA, businessId: "biz-2" }),
        save(3, "Feed", { ...ADA, businessId: "biz-2" }),
      ]),
    );
    render(<OutboxIndicator />);
    act(() => setOutboxOwner(ADA));
    expect(await screen.findByRole("button", { name: "No signal: 1 waiting to send" })).toBeTruthy();
    act(() => setOutboxOwner({ ...ADA, businessId: "biz-2" }));
    expect(await screen.findByRole("button", { name: "No signal: 2 waiting to send" })).toBeTruthy();
  });

  it("says plainly, once, which saves from before an update weren't sent", async () => {
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([save(1, "Spent ₦12,000 on diesel")]));
    render(<OutboxIndicator />);
    act(() => setOutboxOwner(ADA));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
    const [title, options] = toast.warning.mock.calls[0] as [string, { description: string }];
    expect(title).toBe("1 save on this phone wasn't sent");
    expect(options.description).toContain("Please record it again if it's yours: Spent ₦12,000 on diesel.");
    expect(window.localStorage.getItem("fowlex_outbox")).toBeNull();
    // Nothing of it is sent, and the header has nothing waiting.
    setOnline(true);
    act(() => window.dispatchEvent(new Event("online")));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /waiting to send/ })).toBeNull();
  });
});
