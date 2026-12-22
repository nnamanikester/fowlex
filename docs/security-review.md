# Security review (phase 8.8)

Fowlex's own review of the app and the console, December 2026: what was checked, what was found,
how serious it is and what was done. Severity: **High** (someone outside could take money or
another business's data), **Medium** (a real weakness that needs a second mistake or a determined
attacker), **Low** (hardening), **Info** (checked, nothing to fix).

Every High and Medium is fixed, with tests. The outside penetration test is the owner's (section 3).

## 1. Findings

| #   | Area            | Finding                                                                                                                                                                                                                                                                                       | Severity | Status                                                                                                                                                  |
| --- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Headers         | No security headers: no HSTS, the app could be framed (clickjacking), browsers could sniff a file's type, no content security policy.                                                                                                                                                         | Medium   | Fixed                                                                                                                                                   |
| 2   | Uploads         | Receipts, help pictures and account photos were checked only by the type the browser declared. An HTML or SVG file sent as `image/png` was stored and served back from Fowlex's own origin; with no `nosniff` a browser could run it as a page (stored XSS).                                  | Medium   | Fixed                                                                                                                                                   |
| 3   | Sessions (CSRF) | The app relied on `SameSite=Lax` alone. A browser counts `fowlex.com` (the marketing site, hosted elsewhere) as the same site as `app.fowlex.com`, so a compromised marketing page could send changes with a signed-in person's cookie. The console already checked `Origin`; the app didn't. | Medium   | Fixed                                                                                                                                                   |
| 4   | Webhooks        | Resend's delivery reports were checked by signature but not by time, so a captured report could be replayed later. It only sets an email's delivery status.                                                                                                                                   | Low      | Fixed                                                                                                                                                   |
| 5   | Dependencies    | `cross-spawn` (critical, Windows only) and `zod` (high, memory) under `@vercel/blob`'s CLI pieces; not reachable from the app.                                                                                                                                                                | Low      | Fixed (pinned)                                                                                                                                          |
| 6   | Sign-up         | "Is this email free?" says whether an email has an account (needed to sign up).                                                                                                                                                                                                               | Low      | Accepted: rate-limited (8.2), and sign-in and reset never say.                                                                                          |
| 7   | CSP             | Scripts and styles allow `'unsafe-inline'` (Next.js's own inline scripts).                                                                                                                                                                                                                    | Low      | Accepted for now: a per-request nonce would turn every static page dynamic. Revisit with Next's nonce support.                                          |
| 7b  | CSP             | The marketing site's 3D once added `'wasm-unsafe-eval'` and `blob:` in `connect-src` on its hosts. Removed with the 3D (Phase 9 remodel, R9): every host now has the one policy.                                                                                                              | Low      | Closed.                                                                                                                                                 |
| 8   | Sessions        | App sessions are signed tokens (7 days); a stolen cookie works until it expires.                                                                                                                                                                                                              | Low      | Mitigated: every session names its device (8.1), which the person (or "sign out everywhere") can end at once; a password change or reset ends them all. |

### Checked and sound (Info)

- **Passwords**: bcrypt (cost 12), the same answer and the same time for a wrong email or password,
  5 wrong in a row pause the account for 15 minutes, plus per-address limits (8.2). Reset links
  are 256-bit, stored hashed, single use, an hour; a reset ends every session and emails the person.
- **Two-step** (8.1): TOTP secrets encrypted (AES-256-GCM, `ADMIN_TOTP_KEY`); codes used once;
  backup and recovery codes hashed and spent atomically; passkeys bound to the request's host,
  origin checked strictly, challenges single use for 5 minutes, counters checked; required for
  owners, finance and all console staff.
- **Business walls**: the tenant guard (`src/models/plugins/business.ts`) narrows every query inside
  a request to one business and refuses an unnarrowed one outside; a query reaching another business
  is logged and answered 404. Uploads are kept per business and only served to that business.
- **Console**: its own host, its own cookie and signing key (a business token can't pass), a code
  or passkey on every sign-in, 30-minute idle and 8-hour sessions, `Origin` checked, every risky
  action needs a reason and is in the append-only admin audit log; support visits are time-boxed,
  read-only by default and shown to the business.
- **Paystack webhook**: HMAC-SHA512 over the raw body, compared in constant time; each event
  handled once (unique key); transfers and charges are verified with Paystack before money moves,
  never trusted from the body.
- **Money paths**: every balance change is a guarded `$inc` with its ledger line in one transaction;
  payouts and withdrawals hold first, then send with a Paystack idempotency key; withdrawals need
  a PIN and a code, wait 48 hours after the bank account changes, can go to a second owner or
  Fowlex's review, and can be frozen; references are unique so nothing settles twice.
- **Public links**: pay and order links are 144-bit random tokens, rate-limited, and show only what
  that invoice or page needs; a suspended business's links are closed.
- **Cron**: `CRON_SECRET` compared in constant time; jobs are idempotent.
- **Errors**: Sentry events scrubbed to ids only (8.3); a tenant error never reveals another
  business's records.

## 2. What changed

- `src/lib/security/headers.ts`, applied to every response in `next.config.ts`:
  - `Content-Security-Policy`: `default-src 'self'`, scripts, styles, fonts and images from Fowlex only; connections to Fowlex and Sentry; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri` and `form-action 'self'`; `upgrade-insecure-requests`.
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains`.
  - `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
  - `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`.
  - `Permissions-Policy`: the camera and passkeys on Fowlex only; no microphone, location or payment handlers.
    Checked in the browser against every main page and the console's sign-in with no violations.
- `src/lib/security/sniff.ts`: an upload's first bytes must be the JPEG, PNG, WebP, HEIC or PDF its
  type says (receipts, help pictures, account photos); anything else is refused.
- `src/proxy.ts`: a change (POST, PATCH, DELETE…) to the app with an `Origin` that isn't the app's
  own host is refused 403. Webhooks and cron send no `Origin` and are unaffected.
- Resend reports signed more than 5 minutes from now are refused.
- `package.json` `resolutions`: `cross-spawn ^7.1.2`, `zod ^4.6.7`. `yarn audit` is clean.

## 3. The outside penetration test (the owner's)

Give the tester:

1. **Scope**: `https://app.fowlex.com` (the business app, the pay and order links, the customer
   portal), `https://admin.fowlex.com` (the console), and their APIs. Out of scope: Paystack, Resend,
   Vercel and Atlas themselves, and denial of service.
2. **An environment**: a preview or a staging copy pointed at a staging database with Paystack
   **test** keys, never production. Two businesses (so they can try to reach one from the other),
   with an owner, a finance person, a manager, a staff member and a portal customer in each, and two
   console staff (a super admin and a support role), each with an authenticator set up. Seed a year
   of records (`yarn load` builds them) and some pay links and an order page.
3. **What matters most**: reaching another business's records; moving money (payouts, withdrawals,
   top-ups, refunds) without the PIN, the code, the approval or the review; getting into the console
   from the app or without two-step; replaying or forging Paystack and Resend webhooks; uploads that
   run as pages; the public links (guessing, enumeration, rate limits); session handling (fixation,
   device sign-out, password changes).
4. **This document**, `CLAUDE.md` (how the platform works) and the route list (`src/app/api`).
5. **Rules**: test hours, a contact for anything urgent, no real customers' data, report within two
   weeks with severity and steps to reproduce; retest after fixes.

Re-run this review when a new way in is added (a new public link, a new webhook, a new way money
leaves), and at least once a year.
