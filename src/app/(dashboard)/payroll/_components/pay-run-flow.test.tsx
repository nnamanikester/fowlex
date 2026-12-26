// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type PayRunPreview, PayRunFlow } from "./pay-run-flow";
import { totals } from "@/lib/payroll/rules";
import type { RunLine, RunView } from "@/lib/payroll/service";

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

const line = (id: string, name: string, over: Partial<RunLine> = {}): RunLine => ({
  id,
  employeeId: id.padEnd(24, "0"),
  name,
  job: "Farm hand",
  payType: "monthly",
  rateKobo: 6_000_000,
  units: 1,
  basis: "Monthly salary",
  grossKobo: 6_000_000,
  advances: [],
  advanceKobo: 0,
  netKobo: 6_000_000,
  hasBank: true,
  batchIds: [],
  bonusKobo: 0,
  deductionKobo: 0,
  deductionNote: "",
  excluded: false,
  expense: null,
  ...over,
});
const run = (lines: RunLine[], over: Partial<RunView> = {}): RunView => ({
  id: "r1",
  version: 3,
  number: "PAY-2026-12",
  period: "2026-12",
  status: "draft",
  payState: "draft",
  lines,
  totals: totals(lines),
  approvedAt: null,
  ...over,
});
const LINES = [
  line("a1", "Ade", { advanceKobo: 1_000_000, netKobo: 5_000_000 }),
  line("b1", "Bola", { hasBank: false, grossKobo: 3_000_000, netKobo: 3_000_000 }),
];
const approved = (lines = LINES) =>
  run(
    lines.map((l) => ({
      ...l,
      expense: { id: `x${l.id}`, number: "EXP-1", paymentStatus: "unpaid", approval: "approved" },
    })),
    { status: "approved", payState: "to-pay", version: 4 },
  );
const PREVIEW: PayRunPreview = {
  people: [{ name: "Ade", amountKobo: 5_000_000 }],
  charges: {
    kind: "payout",
    feePaidBy: "business",
    currency: "NGN",
    amount: 5_000_000,
    paystackFee: 1_000,
    fowlexCharge: 0,
    net: 5_000_000,
    total: 5_001_000,
    lines: [],
  } as PayRunPreview["charges"],
  availableKobo: 10_000_000,
  enough: true,
};

/** The server: answers by method and path, and keeps what was asked. */
function server(answers: Record<string, unknown | ((body: Record<string, unknown>) => unknown)>) {
  const asked: { call: string; body?: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      const call = `${init?.method ?? "GET"} ${path}`;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      asked.push({ call, body });
      const answer = answers[call];
      if (answer === undefined)
        return new Response(JSON.stringify({ error: { message: "Not here" } }), { status: 404 });
      const value = typeof answer === "function" ? answer(body ?? {}) : answer;
      const { refuse, ...rest } = value as { refuse?: number };
      return new Response(JSON.stringify(refuse ? rest : value), { status: refuse ?? 200 });
    }),
  );
  return asked;
}

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });

describe("a month's pay", () => {
  it("with no changes is approved in two taps, the total in sight, then sent only on Send", async () => {
    const asked = server({
      "POST /api/payroll/r1/approve": approved(),
      "GET /api/payroll/r1/pay": PREVIEW,
      "POST /api/payroll/r1/pay": { run: approved(), results: [{ name: "Ade", status: "sent" }] },
    });
    const onClose = vi.fn();
    render(<PayRunFlow run={run(LINES)} canSend onClose={onClose} />);
    expect(heading("Pay everyone as usual?")).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Everyone's pay" });
    expect(within(list).getByText("− ₦10,000 advance")).toBeTruthy();
    expect(screen.getByText("₦80,000", { selector: "span" })).toBeTruthy();
    // Tap 1.
    tap(/Yes, pay everyone as usual/);
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(
      screen.getByText(
        "Approve December's pay: ₦80,000 to 2 people. ₦10,000 of advances taken back. Bola is paid in cash: no bank account.",
      ),
    ).toBeTruthy();
    // Tap 2.
    tap("Approve ₦80,000");
    expect(await screen.findByRole("heading", { name: "Approved. Send it now?" })).toBeTruthy();
    expect(asked.find((a) => a.call === "POST /api/payroll/r1/approve")!.body).toEqual({ version: 3 });
    expect(await screen.findByRole("list", { name: "Who gets paid" })).toBeTruthy();
    expect(within(screen.getByLabelText("Charges")).getByText("₦50,010.00")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(asked.some((a) => a.call === "POST /api/payroll/r1/pay")).toBe(false);
    tap("Send ₦50,010.00");
    expect(await screen.findByText("1 payment sent.")).toBeTruthy();
    tap("Done");
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it("without online payments, approves and says to pay by hand", async () => {
    server({ "POST /api/payroll/r1/approve": approved() });
    render(<PayRunFlow run={run(LINES)} canSend={false} onClose={vi.fn()} />);
    tap(/Yes, pay everyone as usual/);
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    tap("Approve ₦80,000");
    expect(await screen.findByRole("heading", { name: "Approved" })).toBeTruthy();
    expect(screen.getByText("December's pay is approved: ₦80,000 to 2 people.")).toBeTruthy();
    expect(screen.getByText(/mark their payslip paid/)).toBeTruthy();
  });

  it("changes someone's pay only when asked, one person at a time", async () => {
    const withBonus = run([{ ...LINES[0], bonusKobo: 500_000, netKobo: 5_500_000 }, LINES[1]], { version: 4 });
    const asked = server({
      "PATCH /api/payroll/r1/lines/a10000000000000000000000": withBonus,
      "POST /api/payroll/r1/approve": approved(withBonus.lines),
    });
    render(<PayRunFlow run={run(LINES)} canSend={false} onClose={vi.fn()} />);
    tap(/No, someone's pay is different/);
    expect(heading("Whose pay is different?")).toBeTruthy();
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    tap(/^Ade/);
    expect(heading("What's different for Ade this month?")).toBeTruthy();
    tap(/^A bonus/);
    fireEvent.change(screen.getByLabelText("Bonus"), { target: { value: "5000" } });
    tap(/Next/);
    expect(screen.getByText("Ade gets a ₦5,000 bonus: ₦55,000 to pay for December.")).toBeTruthy();
    tap(/^Save/);
    expect(await screen.findByRole("heading", { name: "Whose pay is different?" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Ade gets a ₦5,000 bonus: ₦55,000 to pay for December.");
    expect(asked.find((a) => a.call.startsWith("PATCH"))!.body).toEqual({
      bonusKobo: 500_000,
      deductionKobo: 0,
      deductionNote: "",
      excluded: false,
      version: 3,
    });
    tap(/That's everyone, next/);
    tap("Approve ₦85,000");
    await vi.waitFor(() =>
      expect(asked.find((a) => a.call === "POST /api/payroll/r1/approve")!.body).toEqual({ version: 4 }),
    );
  });

  it("opened on an approved month, it's the send step alone, and won't send what the wallet can't cover", async () => {
    const asked = server({ "GET /api/payroll/r1/pay": { ...PREVIEW, availableKobo: 4_000_000, enough: false } });
    render(<PayRunFlow run={approved()} canSend onClose={vi.fn()} />);
    expect(heading("Send it from the wallet?")).toBeTruthy();
    expect(screen.queryByText(/^Step/)).toBeNull();
    expect(await screen.findByText("Your wallet doesn't cover all of it.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Top up the wallet" }).getAttribute("href")).toBe("/wallet");
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
    expect(asked.map((a) => a.call)).toEqual(["GET /api/payroll/r1/pay"]);
  });

  it("says what went wrong when the charges can't be worked out, and what Paystack refused", async () => {
    server({
      "GET /api/payroll/r1/pay": { refuse: 409, error: { code: "draft", message: "Approve this pay first." } },
    });
    const { unmount } = render(<PayRunFlow run={approved()} canSend onClose={vi.fn()} />);
    expect(await screen.findByText("Approve this pay first.")).toBeTruthy();
    unmount();
    server({
      "GET /api/payroll/r1/pay": PREVIEW,
      "POST /api/payroll/r1/pay": {
        run: approved(),
        results: [{ name: "Ade", status: "failed", message: "Account closed." }],
      },
    });
    render(<PayRunFlow run={approved()} canSend onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Send ₦50,010.00" }));
    expect(await screen.findByText("Nothing was sent.")).toBeTruthy();
    expect(screen.getByText("Ade: Account closed.")).toBeTruthy();
  });
});
