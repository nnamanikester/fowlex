# Signing in and accounts

Two-step sign-in, passkeys, devices, and the My account pages in the app and the console.

## Two-step sign-in, passkeys and devices

- People in the app (`Account`) may use any mix of an authenticator app (TOTP, the console's
  `src/lib/admin/totp.ts`, secret encrypted with `ADMIN_TOTP_KEY`), passkeys and ten backup codes
  (hashed, each once, made with the first strong method). Two-step is on with an authenticator or a
  passkey (`src/lib/auth/two-step.ts`). The last strong method can't be removed (409 `last_method`).
- Passkeys (`src/lib/webauthn`, `@simplewebauthn/server`; model `Passkey`, owner `account` or
  `platform`): the relying party is the request's host (`relyingPartyOf`), never a fixed domain, and
  the origin must be exactly the request's. Discoverable, user verification required, so a passkey
  is both steps. Challenges (`WebAuthnChallenge`) are spent once and last 5 minutes; a use count
  that goes backwards is refused and logged (`passkey_refused`; synced passkeys' 0 is fine).
- Signing in: a password with two-step on answers `next: "two-step"` and the 10-minute
  `fowlex_two_step` cookie, never a session (`askSecondStep`); `/api/auth/two-step` (code or backup
  code) and `/api/auth/passkey` (`purpose: "sign-in" | "two-step"`) finish it. Password resets and
  invite accepts go through the same step. Wrong codes count with wrong passwords.
- Owners and finance (`TWO_STEP_ROLES`) must have it: `CurrentUser.twoStep` is `grace` (7 days of
  "Not now", `twoStepGraceUntil`) then `due`. The shell shows `TwoStepGate` in place of the page,
  and `requireSession` refuses everything but `/api/account` and `/api/auth` once it's due.
- Devices: each session carries `sid`, a `DeviceSession`; `/security` lists them and signs one or
  every other out. Account routes (`/api/account/*`, `requireSelf`) are refused on support visits.
- Console: staff sign in with a passkey alone, or use one instead of the code; a first sign-in can
  set up a passkey instead of an app. Their own passkeys are at `/security` (account menu). Staff
  reset a colleague's methods (Staff, reason, `staff.manage:reset_authenticator`) and a business
  person's two-step (business page → People, `support.reply:reset_two_step`), both audited.

## My account

- App: `/account` (account menu, and a tab in Settings), every role's, never on a support visit
  (`requireSelf`). Name and phone (`updateProfile`, copied onto memberships), a small photo kept on
  the `Account` (`photo`, at most 200 KB, shrunk in the browser; `/api/account/photo`), the email
  (`requestEmailChange`: a code to the new address and a word to the old; `confirmEmailChange`
  moves the account and every membership only with that code, and tells the old address), the
  password (`changePassword`: the current one first, sign-up's rules; every other device signed
  out, this one re-signed; emailed `passwordChanged`), then 8.1's sign-in methods and devices.
- Forgot password: one link at a time, single use, an hour (`RESET_MINUTES`); the same answer
  whether or not the email exists; rate-limited (8.2); a reset ends every device and emails the
  person; then two-step if it's on.
- Console: `/account` (account menu): name, password (current first, 12+ characters, every other
  session ends), passkeys, the authenticator app (set up beside a passkey, removed only while a
  passkey stays) and new recovery codes. A forgotten console password is never reset by email: a
  super admin uses Staff → Give a new password (reason, `staff.manage:reset_password`, audited;
  `resetPlatformPassword`, so the authenticator and passkeys go too), or `yarn admin:reset-password`
  for the last super admin.
