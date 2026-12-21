import { browserDsn } from "./sentry";

/**
 * Reports an error a page caught (its error screen) to Sentry, when it's on in the browser
 * (NEXT_PUBLIC_SENTRY_DSN). Without it, nothing is loaded. Never throws: reporting must not break
 * the screen that says something went wrong.
 */
export async function reportError(error: unknown) {
  if (!browserDsn()) return false;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error);
    return true;
  } catch {
    return false;
  }
}
