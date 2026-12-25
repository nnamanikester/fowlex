# Security

The security measures in the code. The full review and the penetration-test brief: `docs/security-review.md`.

- The review, its findings and the penetration-test brief: `docs/security-review.md`.
- Every response carries `securityHeaders()` (`src/lib/security/headers.ts`, via `next.config.ts`):
  CSP, HSTS, no framing, nosniff, referrer and permissions policies. A new outside origin (a script,
  an API the browser calls) goes in the CSP there, with its test.
- Uploads are checked by their first bytes (`isWhatItSays`, `src/lib/security/sniff.ts`), never the
  declared type alone; tests make real ones with `realFile()` (`src/test/files.ts`).
- The app's proxy refuses a change whose `Origin` isn't its own host, like the console's.
