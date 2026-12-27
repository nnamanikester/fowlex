// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountMenu } from "./account-menu";
import { SignOutCheck } from "./use-sign-out";
import { type Outgoing, enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot, readSnapshot } from "@/lib/offline/snapshots";
import { keptFor, newPhone } from "@/test/outbox";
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

const ADA = { accountId: "acc-ada", businessId: "biz-1" };
const BAYO = { accountId: "acc-bayo", businessId: "biz-2" };
const save = (n: number, who = ADA): Outgoing => ({
  requestId: `req-000${n}-abcd`,
  url: "/api/expenses",
  body: { amountKobo: n * 100 },
  label: `Spent ₦${n}`,
  savedAt: "2026-12-20T10:00:00Z",
  ...who,
});
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

let requests: { url: string; method: string }[] = [];
let answer = 201;
beforeEach(() => {
  newPhone();
  // No signal: what's saved stays on the phone.
  setOnline(false);
  requests = [];
  answer = 201;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, method: init?.method ?? "GET" });
      return url === "/api/auth/session" ? new Response(null, { status: 204 }) : new Response("{}", { status: answer });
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
/** Saves of someone's, kept on the phone while they were signed in. */
async function savedBy(who: typeof ADA, ...saves: Outgoing[]) {
  setOutboxOwner(who);
  for (const s of saves) enqueue(s);
  await keptFor(who);
}

describe("signing out", () => {
  it("signs straight out when nothing is waiting, even with someone else's saves on the phone", async () => {
    await savedBy(BAYO, save(1, BAYO));
    setOutboxOwner(ADA);
    renderShell();
    await tapSignOut();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/login?reason=signed_out"));
    expect(screen.queryByText(/haven't sent yet/)).toBeNull();
    expect((await keptFor(BAYO)).queued).toHaveLength(1);
  });

  it("asks first when their saves haven't sent, and keeps them for that account only", async () => {
    await savedBy(ADA, save(1), save(2));
    // What Ada and Bayo last saw on this phone.
    await keepSnapshot({ part: "overview.money" }, { cash: 1 }, { who: { ...ADA } });
    await keepSnapshot({ part: "overview.money" }, { cash: 2 }, { who: { ...BAYO } });
    renderShell();
    await tapSignOut();
    expect(await screen.findByRole("heading", { name: "Sign out?" })).toBeTruthy();
    expect(
      screen.getByText("2 things haven't sent yet. Send them now, or keep them for when you sign in again."),
    ).toBeTruthy();
    expect(signedOut()).toBe(false);
    // With no signal, sending now can't work: it says so.
    expect(screen.getByRole("button", { name: /Send now, then sign out/ }).getAttribute("aria-disabled")).toBe("true");

    // Staying signed in changes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Sign out?" })).toBeNull());
    expect(signedOut()).toBe(false);

    // Keeping them: signed out, every snapshot on the phone gone, Ada's saves still hers.
    await tapSignOut();
    fireEvent.click(await screen.findByRole("button", { name: "Keep them and sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/login?reason=signed_out"));
    expect(signedOut()).toBe(true);
    expect((await keptFor(ADA)).queued.map((q) => q.requestId)).toEqual([save(1).requestId, save(2).requestId]);
    expect((await keptFor(BAYO)).queued).toEqual([]);
    expect(await readSnapshot({ part: "overview.money" }, ADA)).toBeNull();
    expect(await readSnapshot({ part: "overview.money" }, BAYO)).toBeNull();
  });

  it("sends them first with a signal, then signs out", async () => {
    await savedBy(ADA, save(1));
    setOnline(true);
    answer = 503; // The server's busy at first: nothing sends on its own.
    renderShell();
    await tapSignOut();
    expect(
      await screen.findByText("1 thing hasn't sent yet. Send it now, or keep it for when you sign in again."),
    ).toBeTruthy();
    answer = 201;
    fireEvent.click(screen.getByRole("button", { name: "Send now, then sign out" }));
    await waitFor(() => expect(signedOut()).toBe(true));
    expect(requests.filter((r) => r.url === "/api/expenses")).not.toHaveLength(0);
    expect((await keptFor(ADA)).queued).toEqual([]);
  });

  it("stays asking when some couldn't send", async () => {
    await savedBy(ADA, save(1));
    setOnline(true);
    answer = 503;
    renderShell();
    await tapSignOut();
    fireEvent.click(await screen.findByRole("button", { name: "Send now, then sign out" }));
    await waitFor(() => expect(requests.some((r) => r.url === "/api/expenses")).toBe(true));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Keep them and sign out" }).getAttribute("aria-disabled")).not.toBe(
        "true",
      ),
    );
    expect(signedOut()).toBe(false);
    expect(screen.getByRole("heading", { name: "Sign out?" })).toBeTruthy();
  });
});
