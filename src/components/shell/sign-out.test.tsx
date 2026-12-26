// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountMenu } from "./account-menu";
import { SignOutCheck } from "./use-sign-out";
import { type Outgoing, setOutboxOwner } from "@/lib/offline/outbox";
import { WorkspaceProvider } from "@/lib/workspace";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/expenses",
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() } }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));
vi.mock("@/components/offline-ready", () => ({ forgetOfflinePages: vi.fn(async () => undefined) }));

const ADA = { accountId: "acc-ada", businessId: "biz-1" };
const save = (n: number, who = ADA): Outgoing => ({
  requestId: `req-000${n}-abcd`,
  url: "/api/expenses",
  body: { amountKobo: n * 100 },
  label: `Spent ₦${n}`,
  savedAt: "2026-12-20T10:00:00Z",
  ...who,
});
const stored = () => JSON.parse(window.localStorage.getItem("fowlex_outbox") ?? "[]") as Outgoing[];

let requests: { url: string; method: string }[] = [];
beforeEach(() => {
  setOutboxOwner(null);
  window.localStorage.clear();
  // No signal: what's saved stays on the phone.
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, method: init?.method ?? "GET" });
      return new Response(null, { status: 204 });
    }),
  );
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
});

function renderShell() {
  return render(
    <WorkspaceProvider me={{ id: "m1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
      <AccountMenu />
      <SignOutCheck />
    </WorkspaceProvider>,
  );
}
async function tapSignOut() {
  fireEvent.click(screen.getByRole("button", { name: "Account: Ada" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /Sign out/ }));
}
const signedOut = () => requests.some((r) => r.url === "/api/auth/session" && r.method === "DELETE");

describe("signing out", () => {
  it("signs straight out when nothing is waiting, even with someone else's saves on the phone", async () => {
    window.localStorage.setItem(
      "fowlex_outbox",
      JSON.stringify([save(1, { accountId: "acc-bayo", businessId: "biz-2" })]),
    );
    renderShell();
    await tapSignOut();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/login?reason=signed_out"));
    expect(screen.queryByText(/haven't been sent yet/)).toBeNull();
    expect(stored()).toHaveLength(1);
  });

  it("warns first when their saves haven't been sent, and keeps them for next time", async () => {
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([save(1), save(2)]));
    renderShell();
    await tapSignOut();
    expect(await screen.findByRole("heading", { name: "Sign out anyway?" })).toBeTruthy();
    expect(
      screen.getByText("2 saves on this phone haven't been sent yet. They'll send next time you sign in."),
    ).toBeTruthy();
    expect(signedOut()).toBe(false);

    // Staying signed in changes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Sign out anyway?" })).toBeNull());
    expect(signedOut()).toBe(false);

    // Signing out anyway: signed out, and the saves are still on the phone, Ada's.
    await tapSignOut();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/login?reason=signed_out"));
    expect(signedOut()).toBe(true);
    expect(stored()).toEqual([save(1), save(2)]);
  });

  it("says one save plainly", async () => {
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([save(1)]));
    renderShell();
    await tapSignOut();
    expect(
      await screen.findByText("1 save on this phone hasn't been sent yet. It'll send next time you sign in."),
    ).toBeTruthy();
  });
});
