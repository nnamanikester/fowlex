import { browserDsn, sentryOptions } from "@/lib/observability/sentry";

/**
 * Runs in the browser before the app starts. Sentry is loaded only when NEXT_PUBLIC_SENTRY_DSN is
 * set (it's fixed at build time, so without it the browser never downloads Sentry). Errors from
 * the console (admin.…) are tagged `app: console` by the scrubber, from the page's address.
 */
const dsn = browserDsn();
if (dsn)
  void import("@sentry/nextjs").then((Sentry) => {
    Sentry.init(sentryOptions(dsn));
  });
