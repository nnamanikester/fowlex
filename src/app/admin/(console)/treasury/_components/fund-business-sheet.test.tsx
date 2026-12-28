// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithQueries as render } from "@/test/query-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FundBusinessSheet } from "./fund-business-sheet";
import { TreasuryBoard } from "./treasury-board";
import { ConsoleProvider } from "../../../_components/console-context";
import type { AdminRole } from "@/lib/admin/permissions";
import type { OwnWithdrawalView } from "@/lib/wallets/own-withdrawal";
import type { TreasuryView } from "@/lib/wallets/treasury";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/treasury",
  useSearchParams: () => new URLSearchParams(nav.query),
}));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const VIEW = {
  mode: "test",
  paystack: "simulated",
  currency: "NGN",
  paystackKobo: 40_000_000,
  paystackError: null,
  platformKobo: 40_000_000,
  differenceKobo: 0,
  heldKobo: 10_000_000,
  oursKobo: 30_000_000,
  inFlightKobo: 0,
  reconcile: null,
  opening: null,
  syncedAt: null,
  funding: null,
  paystackLedger: [],
  platformLedger: [],
  waiting: [],
  can: { open: true, change: true, testMoney: true, check: true },
} as TreasuryView;

const OWN = {
  currency: "NGN",
  oursKobo: 30_000_000,
  setAsideKobo: 10_000_000,
  largestKobo: 19_995_000,
  bank: null,
  bankReadyAt: null,
  pinSet: true,
  can: true,
  withdrawals: { rows: [], total: 0, page: 1, size: 5 },
} as OwnWithdrawalView;

type Sent = { path: string; method: string; body: Record<string, unknown> };
function server() {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      sent.push({ path, method, body: JSON.parse(String(init?.body ?? "{}")) });
      if (path.startsWith("/api/search"))
        return Response.json({
          results: [
            { kind: "business", id: "b1", label: "Green Acres", hint: "ada@green.ng · Growth", href: "/businesses/b1" },
            { kind: "staff", id: "s1", label: "Green Staff", hint: "Support", href: "/staff/s1" },
          ],
        });
      if (path === "/api/businesses/b1/wallet") return Response.json({ amountKobo: 5_000_000, again: false });
      return Response.json(path === "/api/treasury/own" ? OWN : VIEW);
    }),
  );
  return sent;
}

const sheet = (name: string) => screen.getByRole("dialog", { name });
const type = (where: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(where).getByLabelText(label), { target: { value } });

function Treasury({ role }: { role: AdminRole }) {
  return (
    <ConsoleProvider role={role}>
      <TreasuryBoard />
    </ConsoleProvider>
  );
}

describe("funding a business's wallet from Treasury", () => {
  it("finds the business, takes the amount, a reason and its name typed, and sends one request", async () => {
    const sent = server();
    render(<Treasury role="treasury" />);
    const panel = await screen.findByRole("region", { name: "Fund a business" });
    fireEvent.click(within(panel).getByRole("button", { name: "Fund a wallet" }));
    const s = sheet("Fund a business's wallet");
    type(s, "Business", "green");
    // Only businesses are offered.
    const found = await within(s).findByRole("list", { name: "Businesses found" });
    expect(within(found).queryByText("Green Staff")).toBeNull();
    fireEvent.click(within(found).getByRole("button", { name: /Green Acres/ }));
    const chosen = sheet("Fund Green Acres's wallet");
    expect(within(chosen).getByText(/At most ₦200,000.00 now/)).toBeTruthy();

    type(chosen, "Amount", "250000");
    expect(within(chosen).getByText("That's more than Fowlex's own money now.")).toBeTruthy();
    type(chosen, "Amount", "50000");
    type(chosen, "Why", "Making up for the outage on Monday");
    const add = within(chosen).getByRole("button", { name: "Add ₦50,000.00" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    type(chosen, "Type Green Acres to confirm", "Green Acres");
    await act(async () => fireEvent.click(within(chosen).getByRole("button", { name: "Add ₦50,000.00" })));

    const posts = sent.filter((x) => x.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).not.toHaveProperty("message");
    expect(posts[0]).toMatchObject({
      path: "/api/businesses/b1/wallet",
      body: { amountKobo: 5_000_000, reason: "Making up for the outage on Monday", confirm: "Green Acres" },
    });
    expect(String(posts[0].body.key)).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Fund/ })).toBeNull());
  });

  it("isn't offered to support", async () => {
    server();
    render(<Treasury role="support" />);
    await screen.findByRole("region", { name: "Balances" });
    expect(screen.queryByRole("region", { name: "Fund a business" })).toBeNull();
  });
});

describe("funding from the business's page", () => {
  it("knows the business: no search, straight to the amount", async () => {
    const sent = server();
    const onDone = vi.fn();
    render(<FundBusinessSheet open business={{ id: "b1", name: "Green Acres" }} onClose={() => {}} onDone={onDone} />);
    const s = sheet("Fund Green Acres's wallet");
    expect(within(s).queryByLabelText("Business")).toBeNull();
    type(s, "Amount", "50000");
    type(s, "Why", "Making up for the outage on Monday");
    // The reason is private; a message to the owner is optional, and goes when given.
    expect(within(s).getByText(/The owners never see it/)).toBeTruthy();
    type(s, "Message to the owner (optional)", "  Sorry for Monday's outage. ");
    type(s, "Type Green Acres to confirm", "green acres");
    await act(async () => fireEvent.click(within(s).getByRole("button", { name: "Add ₦50,000.00" })));
    const post = sent.filter((x) => x.method === "POST")[0];
    expect(post.path).toBe("/api/businesses/b1/wallet");
    expect(post.body).toMatchObject({
      reason: "Making up for the outage on Monday",
      message: "Sorry for Monday's outage.",
    });
    expect(onDone).toHaveBeenCalledWith({ amountKobo: 5_000_000, business: { id: "b1", name: "Green Acres" } });
  });
});
