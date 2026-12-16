import { describe, expect, it } from "vitest";

import { appOf, routeOf, type ScrubbableEvent, scrubBreadcrumb, scrubEvent, scrubText, scrubUrl } from "./scrub";

const BUSINESS = "65a1f0c2e4b0a1b2c3d4e5f6";
const USER = "65a1f0c2e4b0a1b2c3d4e5f7";

/** An event as Sentry would build it from an error thrown while saving an invoice. */
function thrownEvent() {
  const error = new Error(
    'Couldn\'t save the invoice for Ada Obi (ada@greenacres.ng, +234 803 123 4567): ₦12,500.00 left, amountKobo: 1250000, customerName: "Ada Obi"',
  );
  return {
    message: error.message,
    tags: { businessId: BUSINESS, userId: USER, route: `/api/invoices/${BUSINESS}`, customer: "Ada Obi", plan: "pro" },
    user: { id: USER, email: "ada@greenacres.ng", username: "Ada Obi", ip_address: "102.89.1.1" },
    request: {
      method: "POST",
      url: "https://app.fowlex.com/api/invoices/65a1f0c2e4b0a1b2c3d4e5f6?customer=Ada&amount=12500",
      data: { customer: "Ada Obi", amountKobo: 1250000 },
      cookies: { fowlex_session: "secret" },
      query_string: "customer=Ada&amount=12500",
      headers: { "user-agent": "Mozilla/5.0", cookie: "fowlex_session=secret", authorization: "Bearer x" },
    },
    extra: { invoice: { customer: "Ada Obi", totalKobo: 1250000 } },
    contexts: {
      runtime: { name: "node", version: "v24" },
      invoice: { customer: "Ada Obi" },
    },
    breadcrumbs: [
      { category: "console", message: "Emailing ada@greenacres.ng about ₦12,500", data: { arguments: ["Ada"] } },
      {
        category: "fetch",
        data: { method: "GET", url: "https://app.fowlex.com/pay/AbCdEf1234567890xyz?x=1", status_code: 200 },
      },
    ],
    exception: {
      values: [
        {
          type: "Error",
          value: error.message,
          mechanism: { type: "onRequestError", handled: false, data: { body: "Ada" } },
          stacktrace: {
            frames: [
              {
                function: "saveInvoice",
                filename: "src/lib/invoices/service.ts",
                lineno: 40,
                vars: { customer: "Ada Obi" },
              },
            ],
          },
        },
      ],
    },
  };
}

describe("scrubEvent", () => {
  it("sends a thrown error with the business and person ids and the route, and no names, emails, phones or amounts", () => {
    const event = scrubEvent(thrownEvent());
    const sent = JSON.stringify(event);

    expect(event.tags).toEqual({ businessId: BUSINESS, userId: USER, route: "/api/invoices/[id]", app: "app" });
    expect(event.user).toEqual({ id: USER });
    for (const secret of [
      "Ada",
      "Obi",
      "greenacres",
      "803",
      "4567",
      "12,500",
      "12500",
      "1250000",
      "102.89",
      "fowlex_session",
      "Bearer",
    ])
      expect(sent).not.toContain(secret);

    expect(event.exception!.values![0].value).toBe(
      "Couldn't save the invoice for [name] ([email], [phone]): [amount] left, amountKobo: [amount], customerName: [redacted]",
    );
    expect(event.exception!.values![0].type).toBe("Error");
    // The code that failed is kept; the data in its variables isn't.
    expect(event.exception!.values![0].stacktrace).toEqual({
      frames: [{ function: "saveInvoice", filename: "src/lib/invoices/service.ts", lineno: 40, vars: undefined }],
    });
    expect(event.request).toEqual({
      method: "POST",
      url: "https://app.fowlex.com/api/invoices/[id]",
      headers: { "user-agent": "Mozilla/5.0" },
    });
    expect(event).not.toHaveProperty("extra");
    expect(event.contexts).toEqual({ runtime: { name: "node", version: "v24" } });
    expect(event.breadcrumbs).toEqual([
      { category: "console", message: "Emailing [email] about [amount]", data: undefined },
      { category: "fetch", data: { method: "GET", url: "https://app.fowlex.com/pay/[token]", status_code: 200 } },
    ]);
  });

  it("tags the console's errors as the console's, from its host", () => {
    const event = scrubEvent<ScrubbableEvent>({ request: { url: "https://admin.fowlex.com/api/withdrawals" } });
    expect(event.tags).toEqual({ route: "/api/withdrawals", app: "console" });
  });

  it("keeps an app tag set by the guard, and reads a route from the transaction too", () => {
    const event = scrubEvent({ tags: { app: "console" }, transaction: "GET /pay/AbCdEf1234567890xyz" });
    expect(event).toEqual({ tags: { app: "console" }, transaction: "GET /pay/[token]" });
  });

  it("scrubs a transaction's spans and log entries", () => {
    const event = scrubEvent({
      logentry: { message: "Paid ₦5,000 for Ada", params: ["Ada"] },
      spans: [{ description: "email ada@x.ng", data: { body: "x" } }, { op: "db" }],
    });
    expect(event.logentry).toEqual({ message: "Paid [amount] for [name]" });
    expect(event.spans).toEqual([
      { description: "email [email]", data: undefined },
      { op: "db", data: undefined },
    ]);
  });

  it("leaves an event with nothing personal as it was, but for what it never keeps", () => {
    expect(scrubEvent({ message: "Cannot read properties of undefined", user: {} })).toEqual({
      message: "Cannot read properties of undefined",
      tags: {},
    });
  });
});

describe("scrubText", () => {
  it.each([
    ["write to ada.obi@farm.com.ng", "write to [email]"],
    ["call 08031234567 or 0803-123-4567", "call [phone] or [phone]"],
    ["owes NGN 4500 and 3,000 naira and 250000 kobo", "owes [amount] and [amount] and [amount]"],
    ["balance=250000", "balance=[amount]"],
    ['{"total":"12000"}', '{"total":[amount]}'],
    ["a figure of 1,250,000.50 then 99.95", "a figure of [amount] then [amount]"],
    ["account 0123456789", "account [phone]"],
    ["a reference of 98765", "a reference of [number]"],
    ["Green Acres Farm said no", "[name] said no"],
    ["paid by Chidi", "paid by [name]"],
    ["value 'Ada'", 'value "[redacted]"'],
    [`accountId: ${USER}, businessId=${BUSINESS}`, `accountId: ${USER}, businessId=${BUSINESS}`],
    [`business ${BUSINESS} in 2026 on 16 Dec`, `business ${BUSINESS} in 2026 on 16 Dec`],
  ])("%s", (input, output) => expect(scrubText(input)).toBe(output));
});

describe("routes and urls", () => {
  it("takes ids, numbers, tokens and emails out of a path", () => {
    expect(routeOf(`/batches/${BUSINESS}/logs/3?x=1`)).toBe("/batches/[id]/logs/[n]");
    expect(routeOf("/pay/AbCdEf1234567890xyz")).toBe("/pay/[token]");
    expect(routeOf("/order/green-acres-farm")).toBe("/order/green-acres-farm");
    expect(routeOf("/people/ada@x.ng")).toBe("/people/[redacted]");
    expect(routeOf("/api/invoices/[id]")).toBe("/api/invoices/[id]");
    expect(routeOf("")).toBe("/");
  });

  it("drops a url's query and fragment", () => {
    expect(scrubUrl("https://app.fowlex.com/customers?q=Ada#top")).toBe("https://app.fowlex.com/customers");
    expect(scrubUrl(`/customers/${BUSINESS}?q=Ada`)).toBe("/customers/[id]");
  });

  it("tells the console from the app", () => {
    expect(appOf("https://admin.fowlex.com/")).toBe("console");
    expect(appOf("http://admin.localhost:3000/x")).toBe("console");
    expect(appOf("https://app.fowlex.com/")).toBe("app");
    expect(appOf("not a url")).toBeUndefined();
    expect(appOf(undefined)).toBeUndefined();
  });
});

describe("scrubBreadcrumb", () => {
  it("keeps a navigation's from and to, without ids", () => {
    expect(
      scrubBreadcrumb({
        category: "navigation",
        data: { from: `/batches/${BUSINESS}`, to: "/pay/AbCdEf1234567890xyz" },
      }),
    ).toEqual({
      category: "navigation",
      data: { from: "/batches/[id]", to: "/pay/[token]" },
    });
  });
});
