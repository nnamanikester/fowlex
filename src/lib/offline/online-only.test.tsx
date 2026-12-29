// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowBar } from "@/components/flow";
import { Button } from "@/components/ui/button";
import { TopUp } from "@/components/wallet/wallet-panel";
import { sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { isOffline, useOnline } from "@/lib/offline/online";
import { WHY, needsSignal } from "@/lib/offline/online-only";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * What needs a signal (18.13): it's never kept on the phone, and with no signal its button is
 * calmly disabled and says "Needs a signal." and why.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};

beforeEach(() => {
  newPhone();
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a save that needs a signal", () => {
  it("is never kept on the phone: with no signal it says so instead", async () => {
    setOnline(false);
    await expect(
      sendOrKeep("/api/wallet/top-up", { amountKobo: 100 }, { requestId: "top-0001-abcd", label: "Top up" }),
    ).rejects.toEqual({
      status: 0,
      code: "needs_signal",
      message: "Needs a signal. Real money moves through Paystack, so it happens with a signal.",
    });
    await expect(
      sendOrKeep("/api/expenses/66ab/pay", {}, { requestId: "pay-0001-abcd", label: "Pay" }),
    ).rejects.toMatchObject({ code: "needs_signal" });
    expect((await keptFor(ADA)).queued).toEqual([]);
  });

  it("isn't kept when the signal drops on the way either", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(
      sendOrKeep("/api/users/invites", { email: "a@b.ng" }, { requestId: "inv-0001-abcd", label: "Invite" }),
    ).rejects.toMatchObject({ status: 0, code: "network" });
    expect((await keptFor(ADA)).queued).toEqual([]);
  });

  it("is named by its route and method", () => {
    expect(needsSignal("POST", "wallet/top-up")).toBe("money");
    expect(needsSignal("POST", "account/password")).toBe("identity");
    expect(needsSignal("POST", "users/invites")).toBe("reach");
    expect(needsSignal("POST", "logs")).toBeNull();
  });
});

describe("its button", () => {
  it("is calmly disabled with no signal, saying why, and works as ever with one", () => {
    const pressed = vi.fn();
    const view = () => (
      <Button needsSignal={WHY.money} onClick={pressed}>
        Top up
      </Button>
    );
    const { rerender } = render(view());
    setOnline(false);
    rerender(view());
    const button = screen.getByRole("button", { name: "Top up" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(pressed).not.toHaveBeenCalled();
    expect(screen.getByRole("tooltip").textContent).toBe(
      "Needs a signal. Real money moves through Paystack, so it happens with a signal.",
    );
    act(() => setOnline(true));
    rerender(view());
    fireEvent.click(screen.getByRole("button", { name: "Top up" }));
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("is the same in a flow's bar", () => {
    setOnline(false);
    render(<FlowBar onBack={null} primary={{ label: "Send the invite", onClick: vi.fn(), needsSignal: WHY.reach }} />);
    fireEvent.click(screen.getByRole("button", { name: "Send the invite" }));
    expect(screen.getByRole("tooltip").textContent).toBe(
      "Needs a signal. It reaches someone else at once, so it happens with a signal.",
    );
  });

  it("is on the wallet's Top up", () => {
    setOnline(false);
    render(<TopUp currency="NGN" />);
    const top = screen.getByRole("button", { name: "Top up" });
    expect(top.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(top);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("tooltip").textContent).toMatch(/^Needs a signal\./);
  });
});

describe("the signal, as the browser sees it", () => {
  it("follows the browser, and counts a browser that can't tell as having one", () => {
    setOnline(false);
    expect(isOffline()).toBe(true);
    const { result } = renderHook(() => useOnline());
    expect(result.current).toBe(false);
    act(() => setOnline(true));
    expect(result.current).toBe(true);
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => {
        throw new TypeError("Illegal invocation");
      },
    });
    expect(renderHook(() => useOnline()).result.current).toBe(true);
    setOnline(true);
  });
});
