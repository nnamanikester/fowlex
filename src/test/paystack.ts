import { vi } from "vitest";

/** One call Fowlex made to Paystack, as the mock saw it. */
export type PaystackCall = { url: string; method: string; body: Record<string, unknown> | null };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Paystack's test card, as an authorization it can charge again. */
export const TEST_CARD = {
  authorization_code: "AUTH_abc123",
  reusable: true,
  last4: "4081",
  card_type: "visa ",
  exp_month: "12",
  exp_year: "2030",
  bank: "TEST BANK",
  channel: "card",
};

/**
 * Paystack's API, mocked for billing tests (with a test secret key): checkouts open; a verify
 * answers paid in full with the test card, unless `verify` says otherwise; a saved card is charged
 * as `charge` says (paid, by default); refunds are queued. Every call is kept, in order.
 */
export function mockPaystack({
  verify = () => ({}),
  charge = () => ({}),
  paidAt = "2027-01-15T09:00:00.000Z",
}: {
  verify?: (reference: string) => Record<string, unknown>;
  charge?: (body: Record<string, unknown>) => Record<string, unknown> | Response;
  paidAt?: string;
} = {}) {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_secret");
  const calls: PaystackCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method: init?.method ?? "GET", body });
      if (url.endsWith("/transaction/initialize"))
        return json(200, {
          status: true,
          data: { authorization_url: `https://checkout.paystack.com/${body.reference}` },
        });
      if (url.endsWith("/transaction/charge_authorization")) {
        const answer = charge(body);
        if (answer instanceof Response) return answer;
        return json(200, {
          status: true,
          data: {
            status: "success",
            amount: body.amount,
            fees: 5_000,
            paid_at: paidAt,
            channel: "card",
            authorization: TEST_CARD,
            ...answer,
          },
        });
      }
      if (url.endsWith("/refund")) return json(200, { status: true, data: { status: "pending" } });
      const verified = /\/transaction\/verify\/(.+)$/.exec(url);
      if (verified) {
        const reference = decodeURIComponent(verified[1]);
        const sent = calls.find((c) => c.body?.reference === reference)?.body;
        return json(200, {
          status: true,
          data: {
            status: "success",
            amount: sent?.amount,
            fees: 5_000,
            paid_at: paidAt,
            channel: "card",
            customer: { email: "ada@f.com" },
            authorization: TEST_CARD,
            ...verify(reference),
          },
        });
      }
      return json(404, { status: false, message: "Not found" });
    }),
  );
  return calls;
}
