// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type AdminPayment, SubscriptionAdmin } from "./subscription-admin";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const SUB = {
  status: "active",
  interval: "monthly" as const,
  farmsPaidFor: 2,
  trialEndsAt: null,
  nextChargeAt: "2027-04-30T23:00:00.000Z",
  pausedAt: null,
};
const PLANS = [
  { key: "starter", name: "Starter" },
  { key: "growth", name: "Growth" },
];
const PAID: AdminPayment = {
  id: "p1",
  reference: "bill_abc",
  kind: "subscription",
  status: "success",
  amountKobo: 2_687_500,
  refundedKobo: 0,
  paidAt: "2027-03-15T09:00:00.000Z",
  createdAt: "2027-03-15T09:00:00.000Z",
};

function server(reply: () => Response = () => new Response(JSON.stringify({ ok: true }))) {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: JSON.parse(String(init?.body ?? "{}")) });
      return reply();
    }),
  );
  return sent;
}

const fill = (label: string, value: string) =>
  fireEvent.change(within(screen.getByRole("dialog")).getByLabelText(label), { target: { value } });
const save = (name = "Save") => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));

describe("managing a subscription in the console", () => {
  it("changes the plan, moves a date, gives free months, pauses and cancels, each with a reason", async () => {
    const sent = server();
    const onChange = vi.fn(async () => {});
    render(
      <SubscriptionAdmin
        path="/api/businesses/b1"
        subscription={SUB}
        plans={PLANS}
        payments={[]}
        canChange
        canRefund={false}
        onChange={onChange}
      />,
    );
    const run = async (button: string, fields: [string, string][], expected: Record<string, unknown>) => {
      fireEvent.click(screen.getByRole("button", { name: button }));
      for (const [label, value] of fields) fill(label, value);
      fill("Why", "Asked by the owner on a call");
      save();
      await waitFor(() => expect(sent.at(-1)?.body).toEqual({ ...expected, reason: "Asked by the owner on a call" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await run(
      "Change plan, interval or farms",
      [
        ["Plan", "growth"],
        ["Interval", "yearly"],
        ["Farms", "3"],
      ],
      { action: "plan", plan: "growth", interval: "yearly", farms: 3 },
    );
    await run("Move a date", [["Next charge", "2027-06-01"]], { action: "dates", nextChargeAt: "2027-06-01" });
    await run("Give free months", [["Months", "2"]], { action: "free_months", months: 2 });
    await run("Pause renewals", [], { action: "pause" });
    await run("Cancel the subscription", [["When", "now"]], { action: "cancel", when: "now" });
    expect(sent.every((s) => s.path === "/api/businesses/b1/subscription")).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(5);
  });

  it("a paused one resumes; a trial moves its end; a refusal shows", async () => {
    const sent = server(
      () =>
        new Response(JSON.stringify({ error: { code: "invalid", message: "Choose a day still to come." } }), {
          status: 400,
        }),
    );
    render(
      <SubscriptionAdmin
        path="/api/businesses/b1"
        subscription={{ ...SUB, status: "trialing", pausedAt: "2027-03-01T09:00:00.000Z" }}
        plans={PLANS}
        payments={[]}
        canChange
        canRefund
        onChange={async () => {}}
      />,
    );
    expect(screen.getByText("Paused since 1 Mar 2027")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resume renewals" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Move a date" }));
    fill("Trial ends", "2020-01-01");
    fill("Why", "Asked by the owner on a call");
    save();
    expect(await screen.findByText("Choose a day still to come.")).toBeTruthy();
    expect(sent[0].body).toMatchObject({ action: "dates", trialEndsAt: "2020-01-01" });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  });

  it("refunds part of a payment through the console, with one key however often it's sent", async () => {
    const sent = server();
    const onChange = vi.fn(async () => {});
    render(
      <SubscriptionAdmin
        path="/api/businesses/b1"
        subscription={null}
        plans={PLANS}
        payments={[PAID, { ...PAID, id: "p2", reference: "bill_done", refundedKobo: 2_687_500, status: "refunded" }]}
        canChange
        canRefund
        onChange={onChange}
      />,
    );
    expect(screen.queryByRole("button", { name: "Pause renewals" })).toBeNull();
    const payments = screen.getByRole("list", { name: "Payments" });
    expect(within(payments).getByText("Refunded ₦26,875")).toBeTruthy();
    expect(within(payments).getAllByRole("button", { name: "Refund" })).toHaveLength(1);
    fireEvent.click(within(payments).getByRole("button", { name: "Refund" }));
    expect((within(screen.getByRole("dialog")).getByLabelText("Amount (₦)") as HTMLInputElement).value).toBe("26875");
    fill("Amount (₦)", "10000");
    fill("Why", "Charged twice by mistake");
    save("Refund");
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(sent[0].path).toBe("/api/businesses/b1/payments/p1/refund");
    expect(sent[0].body).toMatchObject({ amountKobo: 1_000_000, reason: "Charged twice by mistake" });
    expect(String(sent[0].body.key)).toMatch(/^k-[a-z0-9]+$/);
    // The whole of what's left: no amount, so the rest goes back.
    fireEvent.click(within(payments).getByRole("button", { name: "Refund" }));
    fill("Why", "Charged twice by mistake");
    save("Refund");
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body.amountKobo).toBeUndefined();
  });

  it("shows nothing to someone who can neither change nor refund", () => {
    const { container } = render(
      <SubscriptionAdmin
        path="/api/businesses/b1"
        subscription={SUB}
        plans={PLANS}
        payments={[PAID]}
        canChange={false}
        canRefund={false}
        onChange={async () => {}}
      />,
    );
    expect(container.innerHTML).toBe("");
  });
});
