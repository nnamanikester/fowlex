// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountMenu } from "./account-menu";
import type { MembershipChoice } from "@/lib/auth/memberships";
import { WorkspaceProvider } from "@/lib/workspace";

const replace = vi.fn();
const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh, push }), usePathname: () => "/inventory" }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, loading: vi.fn(), dismiss: vi.fn() } }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  toastError.mockReset();
});

const BUSINESSES: MembershipChoice[] = [
  { id: "m1", businessId: "b1", businessName: "Fowlex Farms", role: "owner" },
  { id: "m2", businessId: "b2", businessName: "Green Acres", role: "finance" },
];

function renderMenu(businesses = BUSINESSES) {
  return render(
    <WorkspaceProvider
      me={{ id: "m1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      businesses={businesses}
      batches={[]}
    >
      <AccountMenu />
    </WorkspaceProvider>,
  );
}

describe("the business switcher", () => {
  it("isn't there for someone in one business", async () => {
    renderMenu(BUSINESSES.slice(0, 1));
    fireEvent.click(screen.getByRole("button", { name: "Account: Ada" }));
    await screen.findByRole("menuitem", { name: /Sign out/ });
    expect(screen.queryByRole("menuitem", { name: /Fowlex Farms/ })).toBeNull();
  });

  it("opens another business without signing in again", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ home: "/" }), { status: 200 });
      }),
    );
    renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Account: Ada" }));
    // The one open now is marked, and opening it again does nothing.
    fireEvent.click(await screen.findByRole("menuitem", { name: /Fowlex Farms/ }));
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Account: Ada" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Green Acres/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent).toEqual([{ membershipId: "m2" }]);
    expect(refresh).toHaveBeenCalled();
  });

  it("says so when a business couldn't be opened", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 404 })),
    );
    renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Account: Ada" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Green Acres/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("That business couldn't be opened. Try again."));
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("help", () => {
  it("is in everyone's menu, farm staff too", async () => {
    render(
      <WorkspaceProvider me={{ id: "m1", name: "Tunde", email: "tunde@farm.ng", role: "staff" }} batches={[]}>
        <AccountMenu />
      </WorkspaceProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Account: Tunde" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Help/ }));
    expect(push).toHaveBeenCalledWith("/help");
    // And a way to ask Fowlex, from the page they're on.
    fireEvent.click(screen.getByRole("button", { name: "Account: Tunde" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Contact Fowlex/ }));
    expect(push).toHaveBeenCalledWith("/help/contact?from=%2Finventory");
  });
});
