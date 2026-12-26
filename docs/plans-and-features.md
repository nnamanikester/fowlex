# Plans and features

How a business's plan decides what it may use, and Fowlex-wide feature switches.

What a business may use comes from its plan. `src/lib/plans/features.ts` is the one catalog of
switchable features (core ones are in every plan) and limits (`farms`, `team`, `houses`,
`active_batches`; null is unlimited); a test fails if code names a key it doesn't have. A business
points to one plan version (`Business.planId`, versioned in `src/lib/plans/service.ts`), and
`entitlementsOf()` (`src/lib/plans/entitlements.ts`) adds Fowlex's per-business overrides on top.

- An API route a non-core feature owns calls `requireFeature("key")` after its permission check
  (403 `feature_locked`); wherever a counted thing is made, the service calls `requireLimit("key")`
  (403 `limit_reached`). Pages wrap their content in `<RequireFeature>` (the calm `UpgradeSheet`
  when locked); client code asks `useFeature("key")`; jobs pass `everyBusiness(job, { needs })`.
- Fowlex-wide switches sit above every plan (`src/lib/plans/switches.ts`, the one catalog: every
  non-core feature, plus Fowlex-wide ones no plan sells, the `market`; core features have none; a
  test fails if code names a key it doesn't have). Saved as `PlatformSettings.featureSwitches`
  (key → `{ on }`, missing is on) from the console's Settings → Features (plans.edit, a reason,
  audited as `feature_switches`). `entitlementsOf()` leaves a paused feature out whatever the plan
  or an override says (`Entitlements.paused`), so every check above honours it: the API answers
  403 `feature_paused` ("Fowlex has paused this for now. Your records are safe."), `<RequireFeature>`
  shows the calm `PausedSheet` (no way to plans), and plan cards (`planChoices`, `publicPlans`)
  never offer it. A Fowlex-wide one is read with `switchedOn("market")`/`requireSwitchedOn`.
  What's already a business's own stays reachable while a feature is paused: with `online_payments`
  paused, the wallet page still shows (no Top up, a note) and its money can be withdrawn
  (`requireFeatureOrPaused` on the withdrawal, PIN, code, bank, statement and transaction routes;
  `<RequireFeature whilePaused>`); top-ups and withdrawal settings wait.
- With no plans in the database (a fresh one, and every test that doesn't make plans), everything
  is allowed and nothing is limited. A test about plans makes its own with `createPlan()`.
