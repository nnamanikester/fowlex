import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { chargeCard, openCheckout, refundPayment, verifyPayment } from "./paystack";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
beforeEach(() => vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_secret"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function answer(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const r of responses) fetch.mockResolvedValueOnce(r);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const CHARGE = { authorizationCode: "AUTH_x", email: "a@b.ng", amountKobo: 100, reference: "sub_1", metadata: {} };

describe("Fowlex's own Paystack calls", () => {
  it("opens a checkout with the channels asked for, and says so when Paystack won't", async () => {
    const fetch = answer(json(200, { status: true, data: { authorization_url: "https://checkout/x" } }));
    const input = {
      email: "a@b.ng",
      amountKobo: 100,
      reference: "bill_1",
      callbackUrl: "https://app/settings/billing",
      channels: ["card", "bank_transfer"],
      metadata: { purpose: "fowlex_subscription" },
    };
    expect(await openCheckout(input)).toBe("https://checkout/x");
    expect(JSON.parse(String(fetch.mock.calls[0][1]!.body))).toMatchObject({ channels: ["card", "bank_transfer"] });
    answer(json(500, { status: false, message: "Server error" }));
    await expect(openCheckout(input)).rejects.toMatchObject({ status: 503 });
  });

  it("reads a payment with its card, never trusting more than Paystack says", async () => {
    answer(
      json(200, {
        status: true,
        data: {
          status: "success",
          amount: 100,
          requested_amount: 98,
          fees: 2,
          paid_at: "2027-01-15T09:00:00Z",
          channel: "card",
          customer: { email: "a@b.ng" },
          authorization: { authorization_code: "AUTH_x", reusable: true, brand: "mastercard" },
        },
      }),
    );
    expect(await verifyPayment("bill_1")).toEqual({
      status: "success",
      amountKobo: 100,
      requestedKobo: 98,
      feeKobo: 2,
      paidAt: new Date("2027-01-15T09:00:00Z"),
      channel: "card",
      email: "a@b.ng",
      authorization: {
        code: "AUTH_x",
        reusable: true,
        last4: "",
        brand: "mastercard",
        expMonth: "",
        expYear: "",
        bank: "",
        channel: "",
      },
      message: "",
    });
    answer(json(200, { status: true, message: "Verification successful", data: {} }));
    expect(await verifyPayment("bill_1")).toMatchObject({
      status: "",
      amountKobo: 0,
      feeKobo: null,
      paidAt: null,
      authorization: null,
      message: "Verification successful",
    });
    answer(json(404, { status: false, message: "Transaction reference not found" }));
    expect(await verifyPayment("nope")).toBeNull();
    answer(json(500, { status: false }));
    await expect(verifyPayment("bill_1")).rejects.toMatchObject({ status: 503 });
  });

  it("charges a saved card: Paystack's answer as it stands, a refusal as failed, its trouble as a 503", async () => {
    answer(json(200, { status: true, data: { status: "success", amount: 100 } }));
    expect(await chargeCard(CHARGE)).toMatchObject({ status: "success", amountKobo: 100 });
    answer(json(400, { status: false, message: "Duplicate Transaction Reference" }));
    expect(await chargeCard(CHARGE)).toMatchObject({ status: "failed", message: "Duplicate Transaction Reference" });
    answer(json(502, { status: false, message: "Bad gateway" }));
    await expect(chargeCard(CHARGE)).rejects.toMatchObject({ status: 503 });
  });

  it("refunds a payment", async () => {
    const fetch = answer(json(200, { status: true, data: { status: "pending" } }));
    expect(await refundPayment("bill_1")).toBe(true);
    expect(JSON.parse(String(fetch.mock.calls[0][1]!.body))).toEqual({ transaction: "bill_1" });
    answer(json(500, { status: false }));
    await expect(refundPayment("bill_1")).rejects.toMatchObject({ status: 503 });
  });
});
