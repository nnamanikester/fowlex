// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ago } from "./words";
import { WithdrawalsDesk } from "./withdrawals-desk";
import type { DeskWithdrawal } from "@/lib/wallets/withdrawal-desk";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/withdrawals",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};
beforeEach(() => {
  window.localStorage.clear();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.query = "";
  nav.replace.mockReset();
  toast.success.mockReset();
});

const HOUR = 3_600_000;
const row = (f: Partial<DeskWithdrawal> & { id: string; businessName: string }): DeskWithdrawal => ({
  reference: `fwx-wd-${f.id}`,
  amountKobo: 3_000_000,
  currency: "NGN",
  charges: { paystackFee: 5_000, fowlexCharge: 0, total: 3_005_000 },
  status: "review",
  requestedBy: { id: "u1", name: "Ada Obi" },
  bank: { bankName: "GTBank", accountNumber: "••••6785", accountName: "IKEJA LAYERS" },
  approval: null,
  reviewReasons: [],
  decision: null,
  failure: "",
  createdAt: new Date(Date.now() - 26 * HOUR).toISOString(),
  settledAt: null,
  businessId: `b-${f.id}`,
  frozen: false,
  risk: { level: "low", signals: [] },
  retryOf: null,
  retriedAs: null,
  ...f,
});
const LOW = row({
  id: "w1",
  businessName: "Ikeja Layers",
  risk: { level: "low", signals: [{ kind: "first", label: "Their first withdrawal", weight: 1 }] },
});
const HIGH = row({
  id: "w2",
  businessName: "Owerri Broilers",
  amountKobo: 125_000_000,
  charges: { paystackFee: 5_000, fowlexCharge: 0, total: 125_005_000 },
  createdAt: new Date(Date.now() - 2 * HOUR).toISOString(),
  requestedBy: { id: "u2", name: "Tunde Bakare" },
  frozen: true,
  risk: {
    level: "high",
    signals: [
      { kind: "new_bank", label: "To a bank account never paid before, changed 2 days before", weight: 3 },
      { kind: "amount", label: "Above the amount Fowlex reviews", weight: 2 },
      { kind: "device", label: "From an Android phone they haven't used before", weight: 2 },
    ],
  },
});
const FAILED = row({
  id: "w3",
  businessName: "Benin Birds",
  status: "failed",
  failure: "The account number doesn't match the account name.",
});
const PASSING = row({
  id: "w5",
  businessName: "Akure Agro",
  status: "failed",
  failure: "The receiving bank is not available right now",
});
const strip = {
  decisions: 2,
  waitingKobo: 128_000_000,
  oldestHours: 26,
  withOwner: 1,
  withOwnerKobo: 70_000_000,
  processingKobo: 30_500_000,
  failedThisWeek: 1,
  risk: { high: 1, medium: 0, low: 1 },
};
const counts = { review: 2, approval: 1, processing: 2, paid: 7, failed: 1, reversed: 1, closed: 1, all: 15 };
// `sums` is over every withdrawal in the view (more than this page), so not the rows shown added up.
const DESK = { rows: [LOW, HIGH], page: 1, size: 50, total: 2, counts, strip, sums: { amountKobo: 500_000_000 } };
const none = { rows: [], total: 0, page: 1, size: 1 };
const QUEUE = {
  review: none,
  recent: none,
  frozenAll: null,
  frozenBusinesses: {
    rows: [
      {
        businessId: "b-jos",
        businessName: "Jos Highland",
        at: "2026-12-19T15:07:00.000Z",
        byName: "Sade Admin",
        reason: "Chargeback dispute with Paystack",
      },
    ],
    total: 1,
    page: 1,
    size: 25,
  },
  rules: [
    {
      countryCode: "NG",
      currency: "NGN",
      minMinor: 100_000,
      maxPerWithdrawalMinor: 500_000_000,
      maxPerDayMinor: 1_000_000_000,
      reviewAboveMinor: 200_000_000,
      maxPerHour: 3,
    },
  ],
  can: { review: true, freeze: true },
};
const detail = (w: DeskWithdrawal, extra: Record<string, unknown> = {}) => ({
  withdrawal: w,
  wallet: { availableKobo: 50_000_000, currency: "NGN" },
  paystack: { transferCode: null, sentAt: null, status: w.status, checkable: false },
  rules: { reviewAboveKobo: 200_000_000, maxPerDayKobo: 1_000_000_000 },
  events: [{ at: w.createdAt, title: `${w.requestedBy.name} asked for ₦30,000`, detail: "at 1.2.3.4", tone: "info" }],
  ...extra,
});

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(handle: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const out = handle(c) ?? {};
      return out instanceof Response ? out : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}
const server =
  (desk: unknown = DESK, queue: unknown = QUEUE) =>
  (c: Call): unknown => {
    if (c.path.startsWith("/api/withdrawals/desk")) return desk;
    if (c.path.startsWith("/api/withdrawals?")) return queue;
    if (c.path === "/api/withdrawals/bulk") return { approved: 1, skipped: [] };
    if (c.path === "/api/withdrawals/w1") return c.method === "GET" ? detail(LOW) : LOW;
    if (c.path === "/api/withdrawals/w2") return detail(HIGH);
    if (c.path === "/api/withdrawals/w3")
      return detail(FAILED, {
        paystack: { transferCode: "TRF_9", sentAt: FAILED.createdAt, status: "failed", checkable: false },
        retry: "fix_bank",
      });
    if (c.path === "/api/withdrawals/w5")
      return detail(PASSING, {
        paystack: { transferCode: "TRF_5", sentAt: PASSING.createdAt, status: "failed", checkable: false },
        retry: "send_again",
      });
    if (c.path === "/api/withdrawals/w5/retry") return { status: "success" };
    if (c.path === "/api/withdrawals/w3/remind") return { told: true };
    if (c.path.startsWith("/api/businesses?q="))
      return {
        businesses: [
          { id: "b-kano", name: "Kano Hatchery" },
          { id: "b-jos", name: "Jos Highland" },
        ],
      };
    return {};
  };

describe("the Withdrawals desk (the withdrawals redo)", () => {
  it("leads with what needs a decision, the money waiting and the risk, and says why each is flagged", async () => {
    const calls = api(server());
    render(<WithdrawalsDesk canReview canFreeze />);
    const hero = within(await screen.findByRole("region", { name: "Needs a decision" }));
    expect(hero.getByText(/2 withdrawals/)).toBeTruthy();
    expect(hero.getByText("₦1,280,000")).toBeTruthy();
    expect(hero.getByText(/The oldest has waited 26 hours/)).toBeTruthy();
    const byRisk = within(hero.getByRole("list", { name: "By risk" }));
    expect(byRisk.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "High risk1",
      "To check0",
      "Low risk1",
    ]);
    const money = within(screen.getByRole("region", { name: "Money in motion" }));
    expect(money.getByText("₦700,000")).toBeTruthy();
    expect(money.getByText("1 withdrawal for another owner to approve")).toBeTruthy();

    const table = within(screen.getByRole("table", { name: "Withdrawals" }));
    // The totals row is the server's over the whole view, not the two rows here added up.
    expect(document.querySelector("tfoot")!.textContent).toContain("5,000,000");
    expect(table.getByText("To a bank account never paid before, changed 2 days before")).toBeTruthy();
    expect(table.getByText("· 2 more reasons")).toBeTruthy();
    expect(table.getByText("Their first withdrawal")).toBeTruthy();
    expect(table.getByLabelText("Withdrawals frozen for this business")).toBeTruthy();
    expect(table.getByText("by Tunde Bakare")).toBeTruthy();
    expect(calls[0].path).toBe("/api/withdrawals/desk?view=review&page=1&size=50");

    expect(within(screen.getByRole("button", { name: /^Awaiting second owner/ })).getByText("1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Failed/ }));
    expect(nav.replace).toHaveBeenCalledWith("/withdrawals?view=failed", { scroll: false });
    fireEvent.click(table.getByLabelText("Open ₦1,250,000 from Owerri Broilers"));
    expect(nav.replace).toHaveBeenLastCalledWith("/withdrawals?open=w2", { scroll: false });
  });

  it("approves the low-risk ones together, and locks the button with why when none are", async () => {
    const calls = api(server());
    render(<WithdrawalsDesk canReview canFreeze />);
    const table = within(await screen.findByRole("table", { name: "Withdrawals" }));
    fireEvent.click(table.getByRole("checkbox", { name: "Tick Owerri Broilers ₦1,250,000" }));
    const bar = within(screen.getByRole("region", { name: "Ticked rows" }));
    const locked = bar.getByRole("button", { name: /Approve low-risk/ });
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(table.getByRole("checkbox", { name: "Tick Ikeja Layers ₦30,000" }));
    fireEvent.click(bar.getByRole("button", { name: "Approve low-risk (1)" }));
    const sheet = within(screen.getByRole("dialog", { name: "Approve 1 withdrawal" }));
    expect(sheet.getByText(/₦30,000 leaves 1 wallet/)).toBeTruthy();
    expect(sheet.getByText(/1 other withdrawal ticked needs a look of its own/)).toBeTruthy();
    fireEvent.change(sheet.getByLabelText("Why"), { target: { value: "Called each owner this morning" } });
    fireEvent.click(sheet.getByRole("button", { name: "Approve ₦30,000" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("1 withdrawal approved", expect.anything()));
    expect(calls.find((c) => c.path === "/api/withdrawals/bulk")!.body).toEqual({
      ids: ["w1"],
      reason: "Called each owner this morning",
    });
  });

  it("opens one beside the list: why it's flagged, where it goes, its story; approve or reject with a reason", async () => {
    const calls = api(server());
    nav.query = "open=w2";
    render(<WithdrawalsDesk canReview canFreeze />);
    const panel = within(await screen.findByRole("dialog", { name: "₦1,250,000 to Owerri Broilers" }));
    const why = within(await panel.findByRole("region", { name: "Why it's flagged" }));
    expect(why.getByText("High risk")).toBeTruthy();
    expect(why.getByText("Look carefully: call the owner before it goes.")).toBeTruthy();
    expect(why.getByText("From an Android phone they haven't used before")).toBeTruthy();
    const where = within(panel.getByRole("region", { name: "Where it goes" }));
    expect(where.getByText("₦500,000")).toBeTruthy();
    expect(where.getByRole("button", { name: "Copy the reference" })).toBeTruthy();
    expect(
      within(panel.getByRole("region", { name: "What happened" })).getByText("Tunde Bakare asked for ₦30,000"),
    ).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: "Reject" }));
    const reject = within(screen.getByRole("dialog", { name: "Reject ₦1,250,000" }));
    expect(reject.getByText(/₦1,250,050 held for it goes back to the wallet/)).toBeTruthy();
    fireEvent.change(reject.getByLabelText("Why"), { target: { value: "The owner says it wasn't them" } });
    fireEvent.click(reject.getByRole("button", { name: "Reject it" }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/api/withdrawals/w2" && c.method === "POST")!.body).toEqual({
        approve: false,
        reason: "The owner says it wasn't them",
      }),
    );

    fireEvent.click(panel.getByRole("button", { name: "Approve and send ₦1,250,000" }));
    const approve = within(screen.getByRole("dialog", { name: "Approve ₦1,250,000" }));
    expect(approve.getByText(/₦1,250,000 to the bank and ₦50 in charges/)).toBeTruthy();
    fireEvent.change(approve.getByLabelText("Why"), { target: { value: "Owner confirmed on a video call" } });
    fireEvent.click(approve.getByRole("button", { name: "Approve and send" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Withdrawal approved and sent", expect.anything()));
    expect(calls.filter((c) => c.path === "/api/withdrawals/w2" && c.method === "POST").at(-1)!.body).toMatchObject({
      approve: true,
    });
  });

  it("won't send again a failure of the account itself: it says the owners must fix it, and emails them", async () => {
    const calls = api(server());
    nav.query = "view=failed&open=w3";
    render(<WithdrawalsDesk canReview canFreeze />);
    const panel = within(await screen.findByRole("dialog", { name: "₦30,000 to Benin Birds" }));
    const fix = within(await panel.findByRole("region", { name: "The bank account needs fixing" }));
    expect(fix.getByText("The owners must fix their bank account first")).toBeTruthy();
    expect(fix.getByText(/The account number doesn't match the account name\. Sending it again/)).toBeTruthy();
    expect(panel.queryByRole("button", { name: "Send again" })).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Email the owners" }));
    const sheet = within(screen.getByRole("dialog", { name: "Email the owners about their bank account" }));
    expect(sheet.getByText(/fix the business's bank account on the wallet page/)).toBeTruthy();
    fireEvent.change(sheet.getByLabelText("Why"), { target: { value: "Owner asked what went wrong" } });
    fireEvent.click(sheet.getByRole("button", { name: "Email the owners" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("The owners were emailed", expect.anything()));
    expect(calls.find((c) => c.path === "/api/withdrawals/w3/remind")!.body).toEqual({
      reason: "Owner asked what went wrong",
    });
  });

  it("sends a passing failure again once, and asks Paystack about one on its way", async () => {
    const calls = api((c) => {
      if (c.path === "/api/withdrawals/w4")
        return detail(row({ id: "w4", businessName: "Lekki Farms", status: "pending" }), {
          paystack: { transferCode: "TRF_4", sentAt: "2026-12-20T09:00:00.000Z", status: "pending", checkable: true },
        });
      if (c.path === "/api/withdrawals/w4/check")
        return detail(row({ id: "w4", businessName: "Lekki Farms", status: "success" }));
      return server()(c);
    });
    nav.query = "view=failed&open=w5";
    const { rerender } = render(<WithdrawalsDesk canReview canFreeze />);
    const panel = within(await screen.findByRole("dialog", { name: "₦30,000 to Akure Agro" }));
    expect(await panel.findByText("The receiving bank is not available right now")).toBeTruthy();
    expect(panel.getByText("TRF_5")).toBeTruthy();
    expect(panel.queryByRole("region", { name: "The bank account needs fixing" })).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Send again" }));
    const sheet = within(screen.getByRole("dialog", { name: "Send ₦30,000 again" }));
    expect(sheet.getByText(/₦30,050 is held on the wallet again \(₦500,000 available now\)/)).toBeTruthy();
    fireEvent.change(sheet.getByLabelText("Why"), { target: { value: "The bank fixed the account name" } });
    fireEvent.click(sheet.getByRole("button", { name: "Send it again" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sent again: paid", expect.anything()));
    expect(calls.find((c) => c.path === "/api/withdrawals/w5/retry")!.body).toEqual({
      reason: "The bank fixed the account name",
    });

    nav.query = "view=processing&open=w4";
    rerender(<WithdrawalsDesk canReview canFreeze />);
    const next = within(await screen.findByRole("dialog", { name: "₦30,000 to Lekki Farms" }));
    fireEvent.click(await next.findByRole("button", { name: "Ask Paystack now" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Paystack says: paid", expect.anything()));
  });

  it("freezes every business with the money it holds in figures, and one business found by name", async () => {
    const calls = api(server());
    nav.query = "tab=freezes";
    render(<WithdrawalsDesk canReview canFreeze />);
    expect(await screen.findByText("Withdrawals are open")).toBeTruthy();
    expect(screen.getByText("Chargeback dispute with Paystack")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Freeze every business" }));
    const all = within(screen.getByRole("dialog", { name: "Freeze every business's withdrawals" }));
    await waitFor(() =>
      expect(all.getByText(/₦1,980,000 waiting for a decision or a second owner stays held/)).toBeTruthy(),
    );
    expect(all.getByText(/₦305,000 already with Paystack still lands/)).toBeTruthy();
    fireEvent.change(all.getByLabelText("Why"), { target: { value: "Paystack transfers are failing" } });
    fireEvent.click(all.getByRole("button", { name: "Freeze everything" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Every withdrawal frozen", expect.anything()));
    expect(calls.find((c) => c.path === "/api/withdrawals/freeze")!.body).toEqual({
      frozen: true,
      reason: "Paystack transfers are failing",
    });
    // Undo from the toast unfreezes with the reason said.
    toast.success.mock.calls[0][1].action.onClick();
    await waitFor(() =>
      expect(calls.filter((c) => c.path === "/api/withdrawals/freeze").at(-1)!.body).toEqual({
        frozen: false,
        reason: "Undoing: Paystack transfers are failing",
      }),
    );

    fireEvent.change(screen.getByLabelText("Freeze a business"), { target: { value: "ka" } });
    const found = within(await screen.findByRole("list", { name: "Businesses found" }, { timeout: 2000 }));
    expect(found.getByText("Frozen already")).toBeTruthy();
    fireEvent.click(found.getByRole("button", { name: "Freeze Kano Hatchery" }));
    const one = within(screen.getByRole("dialog", { name: "Freeze Kano Hatchery's withdrawals" }));
    fireEvent.change(one.getByLabelText("Why"), { target: { value: "Owner reported a stolen phone" } });
    fireEvent.click(one.getByRole("button", { name: "Freeze" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === "/api/withdrawals/freeze").at(-1)!.body).toEqual({
        businessId: "b-kano",
        frozen: true,
        reason: "Owner reported a stolen phone",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Unfreeze" }));
    const un = within(screen.getByRole("dialog", { name: "Unfreeze Jos Highland" }));
    fireEvent.change(un.getByLabelText("Why"), { target: { value: "Dispute closed in our favour" } });
    fireEvent.click(un.getByRole("button", { name: "Unfreeze" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Jos Highland unfrozen", expect.anything()));
  });

  it("pages the frozen businesses, keeping the page in the address", async () => {
    const calls = api(server(DESK, { ...QUEUE, frozenBusinesses: { ...QUEUE.frozenBusinesses, total: 60, page: 2 } }));
    nav.query = "tab=freezes&frozenPage=2";
    render(<WithdrawalsDesk canReview canFreeze />);
    const frozen = within(await screen.findByRole("region", { name: "Frozen businesses" }));
    expect(await frozen.findByText("26–50")).toBeTruthy();
    expect(calls.some((c) => c.path === "/api/withdrawals?frozenPage=2&frozenSize=25&reviewSize=1&recentSize=1")).toBe(
      true,
    );
    fireEvent.click(frozen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/withdrawals?tab=freezes&frozenPage=3", { scroll: false });
    fireEvent.click(frozen.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/withdrawals?tab=freezes", { scroll: false });
  });

  it("says when everything is frozen, unfreezes it, and edits the limits with a reason", async () => {
    const frozen = {
      ...QUEUE,
      frozenAll: { at: "2026-12-20T08:00:00.000Z", byName: "Sade Admin", reason: "Paystack incident" },
    };
    const calls = api(server(DESK, frozen));
    nav.query = "tab=freezes";
    const { rerender } = render(<WithdrawalsDesk canReview canFreeze />);
    expect(await screen.findByText("Every withdrawal is frozen")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Paystack incident");
    fireEvent.click(screen.getByRole("button", { name: "Unfreeze every business" }));
    const sheet = within(screen.getByRole("dialog", { name: "Unfreeze every business" }));
    fireEvent.change(sheet.getByLabelText("Why"), { target: { value: "Paystack says it's fixed" } });
    fireEvent.click(sheet.getByRole("button", { name: "Unfreeze everything" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Withdrawals open again", expect.anything()));

    nav.query = "tab=limits";
    rerender(<WithdrawalsDesk canReview canFreeze />);
    const most = await screen.findByLabelText("Most at once");
    expect(screen.queryByRole("button", { name: "Save the limits" })).toBeNull();
    fireEvent.change(most, { target: { value: "6,000,000" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("button", { name: "Save the limits" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Reviewed after this many in an hour"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "More farms sell daily now" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the limits" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Limits saved", expect.anything()));
    expect(calls.find((c) => c.path === "/api/withdrawals/rules")!.body).toMatchObject({
      maxPerHour: 5,
      reason: "More farms sell daily now",
    });
  });

  it("pages from the server, is calm when nothing waits, and is read-only without the permission", async () => {
    api(server({ ...DESK, total: 120, strip: { ...strip, decisions: 0, oldestHours: null } }));
    const { unmount } = render(<WithdrawalsDesk canReview={false} canFreeze={false} />);
    expect(await screen.findByText("Nothing needs a decision")).toBeTruthy();
    const pages = within(screen.getByRole("navigation", { name: "Pages" }));
    expect(pages.getByText("1–50")).toBeTruthy();
    expect(pages.getByRole("button", { name: /Previous/ })).toHaveProperty("disabled", true);
    fireEvent.click(pages.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/withdrawals?page=2", { scroll: false });
    expect(screen.queryByRole("checkbox")).toBeNull();
    unmount();

    nav.query = "open=w2";
    api(server());
    render(<WithdrawalsDesk canReview={false} canFreeze={false} />);
    const panel = within(await screen.findByRole("dialog", { name: "₦1,250,000 to Owerri Broilers" }));
    await panel.findByRole("region", { name: "Why it's flagged" });
    expect(panel.queryByRole("button", { name: "Reject" })).toBeNull();
    expect(screen.getByRole("button", { name: "See them" })).toBeTruthy();
  });

  it("sorts, exports what's shown, moves back a page, and says when it can't load", async () => {
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download);
    });
    const failed = row({ ...FAILED, retriedAs: "w9", retryOf: "w0" });
    api(server({ ...DESK, rows: [failed, LOW, HIGH], page: 2, total: 120 }));
    nav.query = "view=all&page=2";
    render(<WithdrawalsDesk canReview canFreeze />);
    const table = within(await screen.findByRole("table", { name: "Withdrawals" }));
    expect(table.getByText("Sent again")).toBeTruthy();
    expect(table.getByText("A retry")).toBeTruthy();
    for (const name of ["Business", "Amount", "Risk", "Asked", "Status"]) {
      fireEvent.click(table.getByRole("button", { name: new RegExp(`^${name}`) }));
    }
    fireEvent.click(screen.getByRole("button", { name: "More for withdrawals" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Export CSV" }));
    expect(files).toEqual(["fowlex-withdrawals-all.csv"]);
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Previous/ }),
    );
    expect(nav.replace).toHaveBeenLastCalledWith("/withdrawals?view=all", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Review them" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/withdrawals", { scroll: false });
    cleanup();

    nav.query = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "forbidden", message: "Not for you." } }), { status: 403 }),
      ),
    );
    render(<WithdrawalsDesk canReview canFreeze />);
    expect(await screen.findByText("Not for you.")).toBeTruthy();
  });

  it("says so when one withdrawal can't be opened or Paystack can't be asked; limits are read-only without the permission", async () => {
    const pending = row({ id: "w4", businessName: "Lekki Farms", status: "otp", retryOf: "w0" });
    api((c) => {
      if (c.path === "/api/withdrawals/gone")
        return new Response(JSON.stringify({ error: { code: "not_found", message: "That withdrawal isn't here." } }), {
          status: 404,
        });
      if (c.path === "/api/withdrawals/w4")
        return detail(pending, {
          paystack: { transferCode: "TRF_4", sentAt: "2026-12-20T09:00:00.000Z", status: "otp", checkable: true },
        });
      if (c.path === "/api/withdrawals/w4/check")
        return new Response(JSON.stringify({ error: { code: "provider", message: "Paystack didn't answer." } }), {
          status: 502,
        });
      return server()(c);
    });
    nav.query = "open=gone";
    const { rerender } = render(<WithdrawalsDesk canReview canFreeze={false} />);
    expect(await screen.findByText("That withdrawal isn't here.")).toBeTruthy();
    nav.query = "open=w4";
    rerender(<WithdrawalsDesk canReview canFreeze={false} />);
    const panel = within(await screen.findByRole("dialog", { name: "₦30,000 to Lekki Farms" }));
    expect(await panel.findByText("Waiting for Paystack's confirmation code")).toBeTruthy();
    expect(panel.getByRole("link", { name: "Open the failed one" }).getAttribute("href")).toBe(
      "/withdrawals?view=all&open=w0",
    );
    fireEvent.click(panel.getByRole("button", { name: "Ask Paystack now" }));
    expect(await panel.findByText("Paystack didn't answer.")).toBeTruthy();

    nav.query = "tab=limits";
    rerender(<WithdrawalsDesk canReview canFreeze={false} />);
    expect(((await screen.findByLabelText("Most at once")) as HTMLInputElement).disabled).toBe(true);
    nav.query = "tab=freezes";
    rerender(<WithdrawalsDesk canReview canFreeze={false} />);
    expect(await screen.findByText("Withdrawals are open")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Freeze every business" })).toBeNull();
    expect(screen.queryByLabelText("Freeze a business")).toBeNull();
  });

  it("closes the bulk sheet without approving anything", async () => {
    const calls = api(server());
    render(<WithdrawalsDesk canReview canFreeze />);
    const table = within(await screen.findByRole("table", { name: "Withdrawals" }));
    fireEvent.click(table.getByRole("checkbox", { name: "Tick Ikeja Layers ₦30,000" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve low-risk" }));
    const sheet = within(screen.getByRole("dialog", { name: "Approve 1 withdrawal" }));
    fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Approve 1 withdrawal" })).toBeNull());
    expect(calls.some((c) => c.path === "/api/withdrawals/bulk")).toBe(false);
  });

  it("says how long something has waited, in words", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    expect(ago("2026-12-20T12:00:00Z", now)).toBe("just now");
    expect(ago("2026-12-20T11:45:00Z", now)).toBe("15 min ago");
    expect(ago("2026-12-20T11:00:00Z", now)).toBe("1 hour ago");
    expect(ago("2026-12-19T10:00:00Z", now)).toBe("26 hours ago");
    expect(ago("2026-12-16T12:00:00Z", now)).toBe("4 days ago");
  });
});
