import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  captureRequestError: vi.fn(),
  captureException: vi.fn(),
  scope: { setTags: vi.fn(), setUser: vi.fn() },
}));
vi.mock("@sentry/nextjs", () => ({
  init: sentry.init,
  captureRequestError: sentry.captureRequestError,
  captureException: sentry.captureException,
  getIsolationScope: () => sentry.scope,
}));

import { reportError } from "./report";
import { browserDsn, sentryOptions, serverDsn, tracesRate } from "./sentry";
import { tagRequest } from "./tags";
import { onRequestError, register } from "@/instrumentation";

const DSN = "https://public@o1.ingest.sentry.io/1";
const env = { ...process.env };
beforeEach(() => {
  delete process.env.SENTRY_DSN;
  delete process.env.NEXT_PUBLIC_SENTRY_DSN;
  delete process.env.SENTRY_TRACES_SAMPLE_RATE;
});
afterEach(() => {
  process.env = { ...env };
});

const requestError = [
  new Error("boom"),
  { path: "/api/x", method: "GET", headers: {} },
  {
    routerKind: "App Router",
    routePath: "/api/x",
    routeType: "route",
    renderSource: undefined,
    revalidateReason: undefined,
  },
] as unknown as Parameters<typeof onRequestError>;

describe("without a DSN", () => {
  it("starts nothing, reports nothing and tags nothing", async () => {
    expect(serverDsn()).toBeUndefined();
    expect(browserDsn()).toBeUndefined();
    await register();
    await onRequestError(...requestError);
    expect(await tagRequest({ businessId: "b" })).toBe(false);
    expect(await reportError(new Error("x"))).toBe(false);
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureRequestError).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(sentry.scope.setTags).not.toHaveBeenCalled();
  });
});

describe("with a DSN", () => {
  it("starts Sentry with no personal data, the scrubber on everything, and no traces by default", async () => {
    process.env.SENTRY_DSN = DSN;
    await register();
    const options = sentry.init.mock.calls[0][0];
    expect(options).toMatchObject({ dsn: DSN, sendDefaultPii: false, tracesSampleRate: 0 });
    const scrubbed = options.beforeSend({ message: "for Ada at ada@x.ng", user: { id: "u", email: "ada@x.ng" } });
    expect(scrubbed).toEqual({ message: "for [name] at [email]", user: { id: "u" }, tags: {} });
    expect(options.beforeSendTransaction({ transaction: "/pay/AbCdEf1234567890xyz" }).transaction).toBe("/pay/[token]");
    expect(options.beforeBreadcrumb({ message: "₦5,000" })).toEqual({ message: "[amount]", data: undefined });
  });

  it("sends request errors", async () => {
    process.env.SENTRY_DSN = DSN;
    await onRequestError(...requestError);
    expect(sentry.captureRequestError).toHaveBeenCalledWith(...requestError);
  });

  it("tags the request with ids and the route without its ids", async () => {
    process.env.SENTRY_DSN = DSN;
    expect(
      await tagRequest({ businessId: "b1", userId: "u1", route: "/api/batches/65a1f0c2e4b0a1b2c3d4e5f6", app: "app" }),
    ).toBe(true);
    expect(sentry.scope.setTags).toHaveBeenCalledWith({
      businessId: "b1",
      userId: "u1",
      route: "/api/batches/[id]",
      app: "app",
    });
    expect(sentry.scope.setUser).toHaveBeenCalledWith({ id: "u1" });
    await tagRequest({ app: "console" });
    expect(sentry.scope.setTags).toHaveBeenLastCalledWith({ app: "console" });
    expect(sentry.scope.setUser).toHaveBeenCalledTimes(1);
  });

  it("reports an error a page caught, in the browser, and never throws", async () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN = DSN;
    const error = new Error("x");
    expect(await reportError(error)).toBe(true);
    expect(sentry.captureException).toHaveBeenCalledWith(error);
    sentry.captureException.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    expect(await reportError(error)).toBe(false);
  });
});

describe("tracesRate", () => {
  it("is off unless a rate between 0 and 1 is set", () => {
    expect(tracesRate(undefined)).toBe(0);
    expect(tracesRate("nope")).toBe(0);
    expect(tracesRate("-1")).toBe(0);
    expect(tracesRate("0.2")).toBe(0.2);
    expect(tracesRate("5")).toBe(1);
  });

  it("reads the environment", () => {
    process.env.SENTRY_TRACES_SAMPLE_RATE = "0.1";
    expect(sentryOptions(DSN).tracesSampleRate).toBe(0.1);
  });
});
