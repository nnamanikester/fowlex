// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    expect((screen.getByLabelText("Above that") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Growth payments (%)") as HTMLInputElement).value).toBe("0.5");
    expect((screen.getByLabelText("Growth payouts, plus (₦)") as HTMLInputElement).value).toBe("20");
    expect((screen.getByLabelText("Starter payments (%)") as HTMLInputElement).value).toBe("0");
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
    fireEvent.change(screen.getByLabelText("Starter payments (%)"), { target: { value: "0.25" } });
    fireEvent.change(screen.getByLabelText("Starter payouts, plus (₦)"), { target: { value: "15" } });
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
    expect((screen.getByLabelText("Why the fees changed") as HTMLTextAreaElement).value).toBe("");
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
    fireEvent.click(await screen.findByRole("button", { name: "Save fees" }));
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
