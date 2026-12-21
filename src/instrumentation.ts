import type { Instrumentation } from "next";

import { sentryOptions, serverDsn } from "@/lib/observability/sentry";

/**
 * Runs once when a server starts. Sentry is started only when SENTRY_DSN is set; without it this
 * does nothing, and no Sentry code is loaded.
 */
export async function register() {
  const dsn = serverDsn();
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(sentryOptions(dsn));
}

/** A server error (a page, a route, the proxy): sent to Sentry, scrubbed, when it's on. */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!serverDsn()) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
};
