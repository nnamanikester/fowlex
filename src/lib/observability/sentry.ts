import type { Breadcrumb, ErrorEvent, NodeOptions } from "@sentry/nextjs";

import { type Breadcrumb as Crumb, type ScrubbableEvent, scrubBreadcrumb, scrubEvent } from "./scrub";

type TransactionEvent = Parameters<NonNullable<NodeOptions["beforeSendTransaction"]>>[0];

/** Sentry's own types and the scrubber's looser one are the same objects. */
const scrubbed = <E>(event: E) => scrubEvent(event as unknown as ScrubbableEvent) as unknown as E;

/**
 * Sentry, only when its DSN is set: `SENTRY_DSN` on the server (the app and the console),
 * `NEXT_PUBLIC_SENTRY_DSN` in the browser. Without them nothing is loaded and nothing is sent.
 * Every event goes through scrubEvent first (src/lib/observability/scrub.ts).
 */
export const serverDsn = () => process.env.SENTRY_DSN || undefined;
export const browserDsn = () => process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;

/** Traces are off unless SENTRY_TRACES_SAMPLE_RATE asks for some (0 to 1): errors are what matter. */
export function tracesRate(
  value = process.env.SENTRY_TRACES_SAMPLE_RATE ?? process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
) {
  const rate = Number(value);
  return Number.isFinite(rate) && rate > 0 ? Math.min(rate, 1) : 0;
}

/** The options every Sentry.init in Fowlex uses: the DSN, no personal data, and the scrubber. */
export function sentryOptions(dsn: string) {
  return {
    dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    release: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
    // Sentry never adds IPs, cookies or bodies of its own accord.
    sendDefaultPii: false,
    tracesSampleRate: tracesRate(),
    beforeSend: (event: ErrorEvent) => scrubbed(event),
    beforeSendTransaction: (event: TransactionEvent) => scrubbed(event),
    beforeBreadcrumb: (crumb: Breadcrumb) => scrubBreadcrumb(crumb as Crumb) as Breadcrumb | null,
  };
}
