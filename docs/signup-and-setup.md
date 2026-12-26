# Sign-up and setup

How a new business signs itself up, chooses a plan and sets up its first farm, and the Getting started card after.

A new business signs itself up at `/auth/signup` (`src/lib/onboarding`, screens in
`src/app/auth/signup`, the frame in `src/components/onboarding/flow.tsx`): one question a screen,
progress by section (`SECTIONS` in `rules.ts`), every answer saved as it's given (`Onboarding`, one
per account) so it resumes on any device. The marketing site links to `/auth/signup?plan=<key>&interval=`.

- The account comes first (`signUp`: name, phone as `+234…` via `phoneOf`, email, password, the terms
  agreed to saved in `TermsAcceptance` with `TERMS_VERSION`/`PRIVACY_VERSION` from `src/lib/legal.ts`),
  with a sign-up cookie (`fowlex_signup`) until the business exists. Signing in with no business but an
  unfinished sign-up goes back to it (`carryOnSigningUp`).
- Its email is confirmed by a 6-digit code or the email's button (`src/lib/onboarding/email.ts`,
  `EmailConfirmation`). `Account.emailConfirmedAt` is null until then; missing on accounts from an
  invite or before sign-up (they're confirmed: `emailConfirmed()`). Until it's confirmed,
  `requireConfirmedEmail` refuses invites (403 `email_unconfirmed`) and money features.
- Choosing the plan (`src/lib/onboarding/plans.ts`): the public plans as the database has them
  (`publicPlans`), monthly or yearly, the one `bestFor` picks first and marked (the cheapest with the
  parts for what they keep and room for their farms), each in plain lines (`planLines`). `actionFor`
  says what its button does: a free trial, a card check first (`/api/billing/card`), or paying now
  (`/api/billing/checkout`) for a plan without a trial; both take `returnTo` (`RETURN_PATHS`).
- `makeBusiness` makes the business with `createBusiness({ name, plan, interval, setup: true })`
  (billing started, wallet opened), the owner on every farm, and Settings' phone and email from the
  account. `Business.setupDoneAt` is null while it's being set up; every other business (made by
  Fowlex, a script, a test, or before sign-up: migration `2026-12-27-set-up`) is set up.
- Setup (`/setup`, `src/lib/onboarding/setup.ts`, `POST /api/setup/[step]`, owners): the first farm
  (name, state from `statesOf`, address), its houses, starter stock (`src/lib/onboarding/starter.ts`,
  made with no reorder alert), expense categories (unticked ones archived), prices (the price list,
  broilers only), each through the real services and saved as answered (`Onboarding.step`, `farmId`,
  `skipped`). The farm and a house are required; the rest can be skipped. `finish` sets
  `setupDoneAt`. Until then the dashboard layout sends owners to `/setup` (`setupPending`); staff
  never see it. A business waiting for its first payment or card is asked for it there first.
- Getting paid (6.4): how customers pay is `Settings.paymentChoice` (`online` | `manual`, null when
  never asked), chosen in setup (required) and in Settings → Payments (`choosePayments`,
  `paymentsOverview`, `src/lib/payments/online.ts`). `takesPaymentsOnline(businessId)` (the plan has
  `online_payments` and the choice isn't `manual`) decides what customers see: Pay now and the pay
  link, or the farm's bank account (invoice email, reminders, pay page, portal). Online asks for the
  withdrawal bank account and PIN through `setFirstBank`/`setFirstPin` (`src/lib/wallets/security.ts`):
  only during setup, with the email confirmed, and only when none is set; changing them later takes
  the password and a code as before. Manual asks for the farm's own account (Settings' bank fields).
- Your team (6.5, optional): invites by email with a role in plain words (`TEAM_CHOICES`: farm
  hand, manager, sales, accounts, partner), on every farm, through `inviteUser`, the same invite as
  Settings → Users (so a confirmed email is needed). There's no SMS provider yet, so no phone invites.
- Motion (`src/lib/onboarding/motion.ts`, `src/components/onboarding/motion.tsx`, "Onboarding motion" in
  `globals.css`): CSS only, no animation library. Screens slide in the direction of travel
  (`directionOf`/`enterClass`), the question then the answers 40ms apart (`Stagger`), on ease-out
  curves under 350ms; only transform and opacity move, nothing waits for an animation, and
  `prefers-reduced-motion` turns every movement into a short fade. Setup's done summary morphs into
  the Overview's checklist card with React's `<ViewTransition name="farm-ready">`.
- Getting started (6.6, `src/lib/onboarding/checklist.ts`, `src/components/onboarding/checklist.tsx`):
  a card on the Overview for an owner of a business that signed up and finished setup: setup itself
  (done), confirm the email (if not), book a batch, log a day, add a customer, send an invoice, finish
  online payments or the bank account on invoices, and whatever setup skipped (team, stock, prices).
  Items tick from the records themselves, each opens its screen, the card can be closed
  (`DELETE /api/setup/checklist`, `checklistDismissedAt`) and is gone once all are done.
