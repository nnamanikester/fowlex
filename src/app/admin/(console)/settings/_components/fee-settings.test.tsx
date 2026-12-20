// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeeSettings } from "./fee-settings";
import { defaultSchedule } from "@/lib/money/charges";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NG = defaultSchedule({ countryCode: "NG", currency: "NGN" });
const SCHEDULE = {
  ...NG,
  fowlex: { growth: { payment: { percentBps: 50, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 2_000 } } },
};
const PLANS = [
  { key: "starter", name: "Starter" },
  { key: "growth", name: "Growth" },
];

function server(reply: (body: Record<string, unknown>) => Response, got: () => Response = () => ok()) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return got();
      const body = JSON.parse(String(init!.body));
      sent.push(body);
      return reply(body);
    }),
  );
  return sent;
}
const ok = () => new Response(JSON.stringify({ schedules: [SCHEDULE], plans: PLANS }));

describe("the console's fee schedule", () => {
  it("shows Paystack's fees and Fowlex's charge per plan, and saves a change with the reason", async () => {
    const sent = server((body) => new Response(JSON.stringify({ schedule: body.schedule })));
    render(<FeeSettings />);
    const pct = (await screen.findByLabelText("Percentage (%)")) as HTMLInputElement;
    expect(pct.value).toBe("1.5");
    expect((screen.getByLabelText("Plus (₦)") as HTMLInputElement).value).toBe("100");
    expect((screen.getByLabelText("At most (₦)") as HTMLInputElement).value).toBe("2,000");
    expect((screen.getByLabelText("Band 1: up to (₦)") as HTMLInputElement).value).toBe("5,000");
    // The last band has no upper limit: it says so, from the band before it.
    expect(screen.getByText("Above ₦50,000")).toBeTruthy();
    expect(screen.queryByLabelText("Band 3: up to (₦)")).toBeNull();
    fireEvent.change(screen.getByLabelText("Band 2: up to (₦)"), { target: { value: "60,000" } });
    expect(screen.getByText("Above ₦60,000")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Band 2: up to (₦)"), { target: { value: " " } });
    expect(screen.getByText("Above ₦…")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Band 2: up to (₦)"), { target: { value: "50,000" } });
    // Fowlex's charge: a table, a row per plan, the columns named once.
    const table = within(screen.getByRole("table", { name: "Fowlex's charge, by plan" }));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Plan",
      "Payments %",
      "Payments + ₦",
      "Payouts %",
      "Payouts + ₦",
    ]);
    expect(table.getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["Starter", "Growth"]);
    expect((table.getByLabelText("Growth: Payments %") as HTMLInputElement).value).toBe("0.5");
    expect((table.getByLabelText("Growth: Payouts + ₦") as HTMLInputElement).value).toBe("20");
    expect((table.getByLabelText("Starter: Payments %") as HTMLInputElement).value).toBe("0");
    // Nothing changed: no reason asked, nothing to save.
    expect(screen.queryByRole("button", { name: "Save fees" })).toBeNull();
    expect(screen.queryByLabelText("Why the fees changed")).toBeNull();
    // Who pays Paystack's fee: the customer, on top, as Fowlex's Paystack is set; it must match it.
    const payer = screen.getByRole("radiogroup", { name: "Who pays Paystack's fee" });
    expect(screen.getByRole("radio", { name: "The customer, on top" }).getAttribute("aria-checked")).toBe("true");
    expect(payer.parentElement!.textContent).toContain(
      "The customer pays the bill plus Paystack's fee; the business gets the bill, less Fowlex's charge.",
    );
    expect(payer.parentElement!.textContent).toContain("It must match the Paystack Dashboard");
    fireEvent.click(screen.getByRole("radio", { name: "The business" }));
    expect(payer.parentElement!.textContent).toContain("Paystack's fee comes off what the business gets.");

    fireEvent.change(pct, { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("At most (₦)"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Band 3: fee (₦)"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("Band 1: up to (₦)"), { target: { value: "4,000" } });
    fireEvent.change(screen.getByLabelText("Starter: Payments %"), { target: { value: "0.25" } });
    fireEvent.change(screen.getByLabelText("Starter: Payouts + ₦"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Why the fees changed"), { target: { value: "Paystack's new rates" } });
    fireEvent.click(screen.getByRole("button", { name: "Save fees" }));
    expect(await screen.findByText("Saved. New charges use it from now on.")).toBeTruthy();
    expect(sent).toEqual([
      {
        reason: "Paystack's new rates",
        schedule: {
          countryCode: "NG",
          currency: "NGN",
          payment: { percentBps: 200, flatMinor: 10_000, flatFromMinor: 250_000, capMinor: null },
          feePaidBy: "business",
          transfer: [
            { upToMinor: 400_000, feeMinor: 1_000 },
            { upToMinor: 5_000_000, feeMinor: 2_500 },
            { upToMinor: null, feeMinor: 6_000 },
          ],
          fowlex: {
            starter: { payment: { percentBps: 25, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 1_500 } },
            growth: { payment: { percentBps: 50, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 2_000 } },
          },
        },
      },
    ]);
    // Saved: nothing left to save.
    expect(screen.queryByLabelText("Why the fees changed")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save fees" })).toBeNull();
  });

  it("shows what the fees being typed do to a ₦10,000 payment and a ₦100,000 payout, as they're typed", async () => {
    server(() => ok());
    const dirty = vi.fn();
    render(<FeeSettings onDirty={dirty} />);
    const example = within(await screen.findByRole("complementary", { name: "Example" }));
    const payment = () => example.getByLabelText("Payment example").textContent;
    const payout = () => example.getByLabelText("Payout example").textContent;
    // Growth (the plan with a charge) first; the customer pays Paystack's fee on top.
    expect(example.getByRole("radio", { name: "Growth" }).getAttribute("aria-checked")).toBe("true");
    expect(payment()).toBe(
      "A ₦10,000.00 payment: the customer pays ₦10,253.81, the business gets ₦9,950.00, Paystack keeps ₦253.81, Fowlex ₦50.00.",
    );
    expect(payout()).toBe(
      "A ₦100,000.00 payout: ₦100,070.00 leaves the wallet, the person paid gets ₦100,000.00, Paystack keeps ₦50.00, Fowlex ₦20.00.",
    );
    // A change shows at once: Fowlex's 0.5% typed as 5% is ₦500.
    fireEvent.change(screen.getByLabelText("Growth: Payments %"), { target: { value: "5" } });
    expect(payment()).toContain("the business gets ₦9,500.00");
    expect(dirty).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("button", { name: "Save fees" })).toBeTruthy();
    // The business paying Paystack's fee: it comes off what it gets.
    fireEvent.click(screen.getByRole("radio", { name: "The business" }));
    expect(payment()).toBe(
      "A ₦10,000.00 payment: the customer pays ₦10,000.00, the business gets ₦9,250.00, Paystack keeps ₦250.00, Fowlex ₦500.00.",
    );
    // Another plan's example; and nothing while a value isn't a number.
    fireEvent.click(example.getByRole("radio", { name: "Starter" }));
    expect(payout()).toContain("Fowlex ₦0.00");
    fireEvent.change(screen.getByLabelText("Percentage (%)"), { target: { value: "a lot" } });
    expect(example.getByText("Fix the values marked to see an example.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Percentage (%)"), { target: { value: "1.5" } });
    fireEvent.change(screen.getByLabelText("Band 1: fee (₦)"), { target: { value: "" } });
    expect(example.getByText("Fix the values marked to see an example.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Band 1: fee (₦)"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Starter: Payouts %"), { target: { value: "x" } });
    expect(example.getByText("Fix the values marked to see an example.")).toBeTruthy();
  });

  it("names a lone band as any amount, and needs no plan choice with one plan", async () => {
    server(
      () => ok(),
      () =>
        new Response(
          JSON.stringify({
            schedules: [{ ...SCHEDULE, transfer: [{ upToMinor: null, feeMinor: 1_000 }], fowlex: {} }],
            plans: [PLANS[0]],
          }),
        ),
    );
    render(<FeeSettings />);
    expect(await screen.findByText("Any amount")).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Example for a business on" })).toBeNull();
    expect(screen.getByLabelText("Payout example").textContent).toContain("Paystack keeps ₦10.00, Fowlex ₦0.00");
  });

  it("sends what isn't a percentage as nothing, and shows the refusal where it belongs", async () => {
    const sent = server(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "invalid", message: "Paystack's percentage is from 0 to 100.", field: "payment" },
          }),
          { status: 400 },
        ),
    );
    render(<FeeSettings />);
    fireEvent.change(await screen.findByLabelText("Percentage (%)"), { target: { value: "a lot" } });
    fireEvent.click(screen.getByRole("button", { name: "Save fees" }));
    await waitFor(() => expect(screen.getByText("Paystack's percentage is from 0 to 100.")).toBeTruthy());
    expect((sent[0].schedule as { payment: { percentBps: unknown } }).payment.percentBps).toBeNull();
  });

  it("shows a refusal about the bands, or a plan's charge, at the top of its part", async () => {
    let field = "transfer";
    server(
      () =>
        new Response(JSON.stringify({ error: { code: "invalid", message: `Bad ${field}.`, field } }), { status: 400 }),
    );
    render(<FeeSettings />);
    fireEvent.change(await screen.findByLabelText("Band 1: fee (₦)"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Save fees" }));
    expect(await screen.findByText("Bad transfer.")).toBeTruthy();
    field = "fowlex.growth.payout";
    fireEvent.click(screen.getByRole("button", { name: "Save fees" }));
    expect(await screen.findByText("Bad fowlex.growth.payout.")).toBeTruthy();
  });

  it("says when the fees can't be read", async () => {
    server(
      () => new Response("{}"),
      () =>
        new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
          status: 403,
        }),
    );
    render(<FeeSettings />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
