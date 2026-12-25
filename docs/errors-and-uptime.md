# Errors and uptime

How errors reach Sentry and how health is checked. Setting up Sentry and the uptime monitor: `docs/operations.md`.

- Sentry (`@sentry/nextjs`) runs only when `SENTRY_DSN` (server: app and console) or
  `NEXT_PUBLIC_SENTRY_DSN` (browser) is set: `src/instrumentation.ts`, `src/instrumentation-client.ts`
  and `reportError` in the error screens load it on demand; without a DSN nothing is loaded. Source
  maps upload only with `SENTRY_AUTH_TOKEN`.
- Every event, transaction and breadcrumb passes `scrubEvent` (`src/lib/observability/scrub.ts`):
  tags `businessId`, `userId`, `route`, `app` only; no names, emails, phones, amounts, bodies,
  cookies, queries, extras or stack variables. `requireSession`/`requireAdmin` tag the request
  (`tagRequest`). Never put personal data in an error's message on purpose all the same.
- `/api/healthz` (and the console's own, `admin…/api/healthz`) pings the database: 200 `{ ok: true }`
  or 503, no sign-in, never cached. The owner's monitor and status page: `docs/operations.md`.
