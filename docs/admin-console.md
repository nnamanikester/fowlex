# The admin console: design study and system

Fowlex's own console (admin.fowlex.com) is where Fowlex's staff run the company: they read how it's
doing, look after businesses, mind the money, keep the platform running and manage each other. The
farmers' app is calm, plain and fast. Staff deserve the same. This document has two parts:

1. **The study:** what the Pickriders admins do well, what the best consoles do, and what we take.
2. **The system:** the console's shell, page templates, components, motion, copy and permissions.

Phase 7 of the platform plan (steps 7.1 to 7.10) builds on it. The business app's design system
(`DESIGN.md`) still applies everywhere. This document adds what's particular to the console.

---

## Part 1: the study

### What we studied

- **Pickriders platform admin** (`~/Workspace/Pickriders/pickrider-admin`): Next.js, React Query,
  TanStack Table, Recharts. Its kit is `src/components/kit/*` and its rules are in its `CLAUDE.md`.
- **Pickriders store admin** (`pickriders_storefront/src/app/admin`): Next.js 16, SWR, its own
  fork of the same kit (`src/components/admin/ui/*`).
- **Fowlex's own business app kit**: `src/components/{ui,kit,tables,analytics,charts,shell}`.
  It was modelled on the Pickriders developer dashboard, and the console already used it.
- **The best consoles we could find**, cited where we take something from them: Stripe Dashboard,
  Linear, Vercel, Shopify admin (Polaris), Paystack, Intercom, Retool, Mercury and Ramp.

### What Pickriders does well (and we keep)

1. **Pages grouped by job.** The sidebar's groups are Overview, Operations, People, Money and
   growth, and System. A person finds a page by what they came to do.
2. **Work waiting is counted where you look.** Nav items carry counts (licences waiting, alerts).
   The dashboard opens with an "attention strip" of chips, and each chip links to the exact
   filtered list.
3. **One table everywhere.** A single `DataTable` handles server sort and paging, filters, date
   ranges, CSV, row skeletons shaped like their columns, cards on phones and a pinned header.
4. **State in the address.** Tables, tabs, ranges and the open drawer live in the query string,
   so views can be shared, and refresh and Back work as expected.
5. **Numbers worked out on the server.** KPI cards come with `{current, previous}` from the
   server and never sum list calls in the browser. Ranges are in Lagos time, with a comment about
   the midnight-to-1am bug.
6. **The risky-action ladder.** Account erasure (`danger-zone.tsx`) goes through five steps:
   1. a checklist of what blocks it;
   2. the email typed, plus a reason;
   3. MFA step-up;
   4. the action itself;
   5. a result screen saying what was changed.

   Wallet refunds and adjustments ask for a reason and say "This change is audited."

7. **Honest live status.** A "Live" or "Polling" pill shows whether the socket is up.
8. **Plain, warm copy.** "Everything across Pickriders, last 30 days. Money in naira, times in
   Lagos." "Still waiting for a rider after 12 minutes." Buttons name the verb.

### What we improve on

1. **One kit, never forked.** The two Pickriders kits have drifted:
   - different sort parameters and page sizes;
   - two toast systems;
   - a legacy shadcn layer beside the new kit.

   The console uses the app's own `src/components`, and extends them in place
   (`MetricCard` gained `selected`, `DataTable` gained density, the palette's frame is shared).

2. **A command palette.** Neither Pickriders app has one; the store admin's "Search" button just
   opens the orders list. Ours searches businesses by name, owner or email, and staff. It also
   lists pages, actions and recent records (Stripe, Linear, Intercom).
3. **Explain locked actions, don't just hide them.** Pickriders hides what a role can't do, and
   behaves differently when a route is refused: one app redirects, the other shows a page. We hide
   what a role can never use (pages, tabs). An action shown beside ones the role can take is
   locked, and says who can do it: "Super admin and Billing can do this. You're Support."
4. **Trend colour that knows which way is good.** Pickriders' trend chips are green whenever a
   number goes up, which is wrong for churn and failed payments. Ours take `invert`.
5. **Saved views, column controls, density.** Pickriders tables have none of these. Ours have
   all three (Polaris index tables, Ramp, Retool).
6. **Accessible overlays.** Pickriders drawers have no focus trap, and its clickable rows can't be
   reached by keyboard. Ours are native `<dialog>`s, and rows open with Enter.
7. **A shared detail template.** Pickriders' vendor page has 15 tabs, and its order page is 1,360
   lines in one file. Ours share one `DetailLayout`: a header, a few tabs in the address, and a
   facts rail.
8. **Breadcrumbs from the route,** where Pickriders writes free-form spans by hand.
9. **One colour for "needs attention".** Amber, as in the app; never red, which means money lost.

### What the best consoles do (and what we take)

| Pattern                    | Where we saw it                                                                                                                                                                                                                                                                       | What we take                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ⌘K for search and actions  | Stripe's search jumps to an object from a pasted id ([docs](https://docs.stripe.com/dashboard/search)). Intercom's ⌘K offers only actions the teammate may take, each with its shortcut ([help](https://www.intercom.com/help/en/articles/6272267-how-to-use-command-k-in-the-inbox)) | One palette: pages, the role's actions, businesses (name, owner, email, a pasted id) and staff from the server, and recent records. Each shortcut shown beside its page. |
| Shortcuts                  | `?` help in Stripe and Linear; G-then-key chords in Linear ([changelog](https://linear.app/changelog/2021-03-25-keyboard-shortcuts-help))                                                                                                                                             | `⌘K` or `/` searches, `G` then a letter jumps to a page, `[` folds the sidebar, `?` lists every shortcut.                                                                |
| Saved views and bulk       | Polaris index table: views as tabs, filters, sort, bulk bar ([docs](https://polaris-react.shopify.com/components/tables/index-table)). Ramp: "Save as new view", CSV of exactly the filtered rows ([support](https://support.ramp.com/accounting-filters-and-custom-views))           | Views as chips over a list (the page's own, and ones each person saves). CSV of exactly what's shown. Column choice. Compact rows.                                       |
| Density                    | Retool row heights ([docs](https://docs.retool.com/apps/guides/data/table/rows))                                                                                                                                                                                                      | Comfortable by default. Compact rows per table, remembered.                                                                                                              |
| Detail pages               | Stripe: two columns, details on the right, each tab with its own URL ([patterns](https://docs.stripe.com/stripe-apps/patterns/full-page-apps)). Linear: properties in a right sidebar, history folded together                                                                        | `DetailLayout`: a header summary, tabs in the address, a facts rail (ids to copy, dates, owner) that drops under the content on phones.                                  |
| Timelines                  | Stripe's payment timeline. Mercury's transaction timeline ([blog](https://mercury.com/blog/new-transactions)). Ramp's per-record audit history                                                                                                                                        | `Timeline`: Lagos days, newest first, who did it, the reason, the exact time on hover.                                                                                   |
| Confirm with consequence   | Stripe refunds: amount, a required reason, never more than paid ([docs](https://docs.stripe.com/refunds)). Vercel and GitHub: type the name to delete                                                                                                                                 | `ConfirmSheet`: what happens in figures, why (10+ characters, audited), the name typed only for what can't be undone.                                                    |
| Toasts and undo            | Geist: "{Noun} {past participle}", Undo for 5–10 s only when safe, no toasts for permission or billing failures ([design](https://vercel.com/design/toast))                                                                                                                           | `done("Subscription paused", { undo })` for 8 s. Never Undo for money that moved: that's a reversing entry. Errors stay in the sheet or form that caused them.           |
| Skeletons and empty states | Geist: size skeletons like the content ([design](https://vercel.com/design/skeleton)). Polaris: say why it's empty, then the one action ([docs](https://shopify.dev/docs/api/app-home/patterns/compositions/empty-state)). Stripe: a different message when filters are on            | Page, table, chart and detail skeletons in the shell. Empty states that teach. "Nothing matches these filters" kept apart from empty.                                    |
| Metric definitions         | Stripe Billing: MRR from active and past-due subscriptions, yearly ÷ 12, no tax or trials; trial conversion; churn as MRR going to zero ([docs](https://docs.stripe.com/billing/subscriptions/analytics))                                                                             | Our definitions are written on the dashboard and in `src/lib/admin/metrics`. They follow Stripe's, with Fowlex's rules (deals, grace, pauses).                           |
| Dark mode, phones          | Mercury and Linear: system, light and dark. Polaris tables stack on phones. Vercel drops ⌘K on phones                                                                                                                                                                                 | Light, dark and system from day one. Every page works at 390px. On a phone ⌘K becomes a search button in the top bar.                                                    |
| Voice                      | Polaris: plain, honest, no "fatal" or "invalid" ([voice](https://shopify.dev/docs/apps/design/content/voice-and-tone)). Stripe: active voice, clear titles                                                                                                                            | The copy rules below.                                                                                                                                                    |

### The ten decisions that matter most

1. **The console is the app's kit, marked violet.** We use the same tokens, type, components and
   motion, plus one colour no business screen uses: a violet stripe along the top, an Admin badge,
   and the violet edge on the page you're on. Staff never take it for a business's dashboard, and
   one kit means one bar for quality.
2. **The sidebar is grouped by job:** Overview, Customers, Money, Platform, Team. It shows only
   what the role may open, folds to a rail (`[`), and becomes a drawer on phones.
3. **⌘K is the front door.** It searches businesses (name, owner, email, a pasted id) and staff on
   the server, never returning what the role can't open. It also lists pages, the role's actions,
   recent records and the theme. `G` then a letter jumps; `?` lists it all.
4. **Test or live is always in view.** The top bar's badge is amber "Test mode" or green "Live",
   so a test figure is never read as real money.
5. **Five page templates and nothing else:** overview, list, detail, settings, queue. A new
   page picks one.
6. **Every view is an address.** Period, tab, filters and metric live in the query string, so a
   link pasted into a support thread opens the same view.
7. **One way to make a risky change:** the `ConfirmSheet`. It says what happens in figures and
   asks why (10+ characters, audited). For what can't be undone, the business's name is typed.
   The button names the action. On failure the sheet stays open with the error.
8. **Permission-aware, honestly.** What a role can never use is hidden. An action it can't take,
   beside ones it can, is locked and says who can (`lockedReason`). The server checks every
   change again.
9. **Numbers follow published definitions,** worked out on the server from the real records and
   written on the page. MRR uses the same `priceOf` / `quoteFor` as checkout, so the dashboard,
   the Subscriptions list and an owner's billing page agree to the kobo.
10. **Calm by default.** Amber for attention, red only for loss or failure, colour always with a
    word, skeletons shaped like what's coming, motion that only paints (and stops for reduced
    motion), and plain sentences.

---

## Part 2: the system

### The shell (`src/app/admin/_components/admin-shell.tsx`)

**Top to bottom.** First the violet stripe, sticky. Then the sidebar beside a top bar, with the
page below the top bar.

**Sidebar (lg and up).**

- The charcoal `nav` surface, with a violet glow in its top corner. The app's glow is comb red.
- The cream logo with the Admin badge.
- "Search or jump to… ⌘K".
- The pages in groups:

  | Group     | Pages                                                  |
  | --------- | ------------------------------------------------------ |
  | Overview  | Dashboard                                              |
  | Customers | Businesses, Subscriptions, Deals, Support, Help centre |
  | Money     | Treasury, Withdrawals, Plans                           |
  | Platform  | Operations, Settings                                   |
  | Team      | Staff, Audit                                           |

- Groups the role has nothing in are left out (`adminGroupsFor`).
- A soft highlight with a violet edge slides to the page you open.
- Hovering a page shows its shortcut (`G` `B`).
- It folds to a rail of icons with labels on hover (`[` or the round handle), remembered per
  browser.

**Top bar.**

- On the left, the breadcrumb: Fowlex Admin › page › record. The record's name comes from the page
  through `useCrumb` / `<Crumb>`.
- On the right:
  - Search ⌘K (an icon on phones);
  - the **environment badge** (Test mode, amber, or Live, green; from `walletMode()`);
  - **you**: an avatar menu with your name, role and email, the theme (light, system, dark),
    keyboard shortcuts and sign out.
- It gains a hairline and blur once the page scrolls.

**Below lg.** A slim top bar (menu, the F icon, search, the badge, you). The full sidebar opens as a
drawer, closes on Escape, a tap outside or opening a page, and locks the page behind it. The console
works at 390px.

**Shortcuts.**

| Keys                 | What it does                            |
| -------------------- | --------------------------------------- |
| `⌘K` / `Ctrl K`, `/` | Search                                  |
| `G` then a letter    | Go to a page (only pages the role sees) |
| `[`                  | Fold or unfold the sidebar              |
| `?`                  | Show every shortcut                     |
| `Esc`                | Close what's open                       |

None fire while typing or while a dialog is open.

**Page letters:**

| Group     | Page          | Letter |
| --------- | ------------- | ------ |
| Overview  | Dashboard     | D      |
| Customers | Businesses    | B      |
| Customers | Subscriptions | S      |
| Customers | Deals         | E      |
| Customers | Support       | U      |
| Customers | Help centre   | H      |
| Money     | Treasury      | T      |
| Money     | Withdrawals   | W      |
| Money     | Plans         | P      |
| Platform  | Operations    | O      |
| Platform  | Settings      | X      |
| Team      | Staff         | M      |
| Team      | Audit         | A      |

**The command palette** (`admin-palette.tsx`, on the shared `CommandMenu` frame in
`src/components/shell/command-menu.tsx`):

- Recent (the last five records opened from it, in this browser).
- Go to (the role's pages, with their letters).
- Actions, only those the role may take:
  - Agree a deal;
  - Check waiting payments;
  - Review withdrawals;
  - Answer support messages;
  - Write a help guide;
  - Edit plans;
  - Invite a staff member;
  - Keyboard shortcuts.
- Businesses and Staff, from `/api/search` as you type: two letters or more, after a 200ms pause.
  `consoleSearch` returns only what the role may open: businesses with `businesses.read`, staff
  with `staff.manage`.
- Preferences (theme) and Account (sign out).

### Page templates

Every page is one of these. Pick the template first, then fill it from the kit.

1. **Overview / analytics** (the Dashboard, a page's Analytics tab).
   - `PageHeader` with the `PeriodPicker` in its actions.
   - An attention strip when something waits (chips linking to filtered lists).
   - A grid of `MetricCard`s. Each has the number, its change against the period before
     (`invert` when down is good) and a sparkline. Each card links to `?metric=`, which puts its
     trend in the big chart below, marked `selected`.
   - Then the chart (`TrendChart`, with View as table), then breakdowns (`BreakdownBar`, `BarList`).
   - How each number is worked out sits at the foot of the page, in one line each.
2. **List** (Businesses, Subscriptions, Deals, Withdrawals, Audit).
   - `PageHeader` with the page's one action.
   - `SavedViews` chips: the page's own ("All", "Past due", "Trials ending") with counts, then
     ones the person saved.
   - The `DataTable`: search, filters as `FilterMenu` pills in its toolbar, sortable headers,
     Columns (with Compact rows), Export CSV of exactly what's shown, and pages. Phones get cards.
   - Filters live in the address. A row opens its detail page; Enter opens a focused row.
3. **Detail** (a business, a staff member, a withdrawal). `DetailLayout`:
   - **Header:** name, status pills, a meta line, up to three actions (the rest in a `Menu`).
   - **Tabs** in the address (`?tab=`).
   - **The tab's content:** panels, tables, the `Timeline`.
   - **The facts rail:** `Facts` cards with ids to copy, dates, owner and region. It sits on the
     right from lg and under the content below that.
   - Changes open a `ConfirmSheet` from the action that makes them.
4. **Settings** (Settings, Plans).
   - `PageHeader`, then one `Panel` per subject, each with its own Save, plus a reason when the
     change is audited.
   - A change that affects businesses lists who it affects before it's saved, as Plans does.
5. **Queue / inbox** (Support, Withdrawals waiting, Operations failures).
   - Views as chips (Open, Waiting on us, Resolved) with counts.
   - A list of items, oldest waiting first, each with how long it has waited.
   - Opening one shows the item with its next action at the bottom ("Reply", "Approve ₦250,000").
   - Finishing it moves to the next one.

### Components, and when to use each

The app's kit comes first; the console adds only what it lacks, in the same folders so the app
can use them too.

| Need                                           | Use                                                                                    | Where                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| A page's title, one line, its actions          | `PageHeader`                                                                           | `components/kit/page-header.tsx`            |
| A headline number with change and trend        | `MetricCard` (`delta`, `invert`, `spark`, `href`, `selected`)                          | `components/kit/metric-card.tsx`            |
| A plain number in a row                        | `StatCard`                                                                             | `components/kit/stat-card.tsx`              |
| The period a page covers                       | `PeriodPicker` (in the address, with custom days)                                      | `components/analytics/period-picker.tsx`    |
| A trend over time                              | `TrendChart` (View as table underneath)                                                | `components/charts`                         |
| Part of a whole                                | `BreakdownBar`; a ranking: `BarList`                                                   | `components/charts`                         |
| A list of records                              | `DataTable` (+ `density`, Columns, CSV)                                                | `components/tables/data-table.tsx`          |
| Named filters over a list                      | `SavedViews`                                                                           | `components/tables/saved-views.tsx`         |
| One filter                                     | `FilterMenu`                                                                           | `components/kit/filter-menu.tsx`            |
| One record's page                              | `DetailLayout`, `Facts`                                                                | `components/kit/detail-layout.tsx`          |
| What happened to a record                      | `Timeline`                                                                             | `components/kit/timeline.tsx`               |
| A section of a page                            | `Panel`                                                                                | `components/kit/panel.tsx`                  |
| A quick look at a row, or a form beside a list | `Sheet`                                                                                | `components/ui/sheet.tsx`                   |
| A change that matters (audited, has a reason)  | `ConfirmSheet`                                                                         | `components/kit/confirm-sheet.tsx`          |
| A short yes/no that isn't audited              | `ConfirmDialog`                                                                        | `components/kit/confirm-dialog.tsx`         |
| A change done                                  | `done(message, { undo })`                                                              | `components/kit/notify.ts`                  |
| Nothing here yet                               | `EmptyState` (why it's empty, the one action)                                          | `components/kit/empty-state.tsx`            |
| Waiting for data                               | `PageSkeleton`, `TableSkeleton`, `ChartSkeleton`, `DetailSkeleton`, `StatCardSkeleton` | `components/kit/skeletons.tsx`              |
| An id people copy                              | `IdText`, `CopyButton`                                                                 | `components/kit`                            |
| Status                                         | `Badge` (always a word)                                                                | `components/ui/badge.tsx`                   |
| Row actions                                    | `Menu`, `MenuItem`                                                                     | `components/ui/menu.tsx`                    |
| What the role may do                           | `useConsole()` → `can`, `why`                                                          | `app/admin/_components/console-context.tsx` |
| The record's name in the breadcrumb            | `useCrumb(name)` / `<Crumb label>`                                                     | `app/admin/_components/crumb.tsx`           |

**Rules of use:**

- **Sheet vs modal.** Use a sheet for anything with a form or a list, because the page stays in
  view behind it. A modal is only for a short question.
- **One primary action per view.** It's charcoal (cream in dark mode). Destructive actions are red,
  and only at the moment they act.
- **Three actions on a record's header at most.** The rest go in its menu.
- **Money:** `formatNaira(kobo)`, right-aligned, tabular figures. Compact (`₦1.2M`) on cards and
  axes, with the full figure for screen readers (`valueText`) and in tables.
- **Dates and times:** Lagos days, written "16 Dec 2026". Times are 24-hour, with the exact
  moment on hover.

### Data, loading and errors

- **Pages are server components** that read with the same services the APIs use: per request
  (`connection()`), inside `Suspense`, with a skeleton as the fallback. `loading.tsx` draws the
  page's shape inside the shell while the server works.
- **Interactive parts** are client components. They call the console's APIs (`/api/...` on the
  admin host) through `authRequest`, which gives every failure words.
- **Errors stay where they happened:**
  - a field's error under the field;
  - a sheet's error in the sheet, which stays open;
  - a page that failed to load says so in a `FormAlert`, with Try again.
- No toasts for errors that need reading.

### Motion

The console moves the way sign-up and setup do (`src/components/onboarding/motion.tsx`). Motion
only paints and never waits:

| What                    | How                                                                     |
| ----------------------- | ----------------------------------------------------------------------- |
| Pages arriving          | Slide up 6px and fade, 200ms (`animate-slide-up`)                       |
| The sidebar's highlight | Slides to the page you open (300ms ease-out)                            |
| The rail                | Folds in 300ms                                                          |
| Drawers                 | Slide in from the left (260ms)                                          |
| Sheets                  | Rise from the bottom on phones and fade in on the right from md         |
| The palette and dialogs | Pop in at 96% to 100% (200ms)                                           |
| Metric cards            | Arrive one after another (`Stagger`); counts may roll (`RollingNumber`) |
| Buttons                 | Press to 97% and show a spinner over the label                          |

`prefers-reduced-motion` turns all of it off: `globals.css` shortens every animation and
transition, and the motion helpers show the end state at once.

### Copy

- **Plain words a new hire reads the same way as the founder.** Sentence case everywhere.
- **Name buttons by what they do:**
  - "Refund ₦12,500", "Pause subscription", "Suspend Harbour Birds";
  - never "Submit", "Confirm" or "OK".
- **Say what happens, in figures,** before it happens: "₦12,500 goes back to the card ending 4242. The owner is emailed."
- **After it happens, past tense, no "successfully":** "Subscription paused".
- **Errors say what went wrong and what to do,** in two short sentences: "Paystack didn't answer.
  Try again in a minute."
- **Ask for a reason as "Why".** The hint says where it goes ("Kept in the audit log with your
  name"), with a counter: "4 more to go".
- **Empty states say why, then the one thing to do:** "No deals yet. Agree one from a business's
  page."
- **Never these:**
  - "fatal", "invalid", "forbidden";
  - "error occurred";
  - jargon a support person wouldn't say to an owner.
- **Units and formats:**
  - Money: ₦ with two decimals, or compact on cards.
  - Dates: "16 Dec 2026". Times: Lagos, "14:05".
  - Counts as words where it reads better: "1 business", "12 businesses".

### Permission-aware UI

The table of who does what is `src/lib/admin/permissions.ts`. Every API route checks it again, so
the screen only keeps itself honest:

1. **A page a role can't open** isn't in its sidebar, palette or shortcuts, and is a 404 if typed
   (`Allowed`, `mayOpen`).
2. **A tab or panel a role can never use** is left out (a support person never sees Refunds).
3. **An action shown beside ones the role can take** is shown locked, with who can:
   `<Button disabled={!can("refund.issue")} reason={why("refund.issue") ?? undefined}>`. It reads
   "Super admin and Billing can do this. You're Support." on hover, focus or tap.
4. **The palette's actions and search results** are filtered by role on both sides: the browser
   lists only the role's actions, and `/api/search` returns only records the role may open.
5. **Changes that need a second permission** ask for it on the server (impersonation's write mode
   in 7.4). The sheet says so before anyone tries.

### Phase 7, page by page

| Step                   | Template                                   | Built from                                                               |
| ---------------------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| 7.1 Dashboard          | Overview                                   | `metrics.ts`, `MetricCard`, `TrendChart`, `BreakdownBar`, `PeriodPicker` |
| 7.2 Businesses         | List                                       | `SavedViews`, `DataTable`, `FilterMenu`                                  |
| 7.3 A business         | Detail                                     | `DetailLayout`, `Facts`, `Timeline`, `ConfirmSheet`                      |
| 7.4 Look as a business | Banner over the app, plus a `ConfirmSheet` | `impersonate.ts`                                                         |
| 7.5 Suspend and delete | `ConfirmSheet`; typed name for delete      | The business page                                                        |
| 7.6 Treasury           | Overview, then lists                       | Treasury tabs                                                            |
| 7.7 Operations         | Queue and list                             | Jobs, webhooks, email                                                    |
| 7.8 Messages           | List and editor (Settings)                 |                                                                          |
| 7.9 Data requests      | Queue                                      |                                                                          |
| 7.10 Staff             | List and detail                            |                                                                          |

---

## Part 3: the page redos

Seven pages were redone to the bar below after the owner used the console. Each section lists the
jobs staff do there, the layout, the controls, the states, the permissions, and what we take from
the best consoles.

**The bar.**

- **Lists:** real tables with saved views (with counts), filters in the address, search, sortable
  and choosable columns, density, CSV, bulk actions where they make sense, and pages that cope with
  10,000 rows. A row opens its record.
- **Records:** a header with status and the main actions, a facts rail, tabs, and a timeline of who
  did what, why and when.
- **Actions:** each one is where the thing is. A risky one goes through ConfirmSheet with the
  consequence in figures (`priceOf`, `quoteFor`, `chargesFor`, never guessed) and a reason.
- **Feel:** consistent spacing and type, skeletons, keyboard (j/k, Enter, /, ⌘K), and it works at
  390px.

### Plans

**Jobs.**

- Weekly: compare plans and see what each earns.
- Monthly: open a plan to see who's on it and on which version.
- A few times a year: change prices or features, and move subscribers; add a plan for a new market;
  retire an old one; reorder or hide what sign-up offers.

**Audit of the old page.**

- **Not comparable.** It was a stack of tall cards, with features as one long dotted line, so two
  plans couldn't be compared at a glance.
- **No revenue.** A plan showed only a bare count of businesses: nothing by version, and no MRR.
- **No record.** There was no page for a plan: no versions, no diff between them, no timeline.
- **Thin editing.** The editor was a modal. The move-subscribers step listed names but not what
  anyone would pay.
- **Mechanical ordering.** Order was one step up or down, each step asking for a reason. Hide and
  show were an unlabelled eye icon.
- **No retiring.** There was no way to stop offering a plan while keeping its businesses.
- **Phone.** At 390 the description wrapped one word per line beside the buttons.

**Layout.**

- **Catalog `/plans`.**
  - A strip at the top: plans in use, businesses on a plan, paying, and MRR.
  - Views: In use, Hidden, Archived, All (with counts).
  - Tabs: Catalog | Feature matrix.
  - **Catalog:** plan cards in a responsive grid. Each card shows its price, farms, trial, its
    subscribers by version, its MRR, and badges (Default, Hidden, Archived). A card opens the plan.
    **Reorder** turns the grid into a drag list (with ↑/↓ on the keyboard) and saves the whole order
    once, with a reason.
  - **Feature matrix:** every feature and limit against every plan in use, in one grid, with sticky
    feature names and plan headings.
- **Record `/plans/[key]`.**
  - Header: name, version and badges.
  - Actions: Edit, Show or Hide, Archive or Restore.
  - Facts rail: prices, farms, trial, subscribers, MRR, moving at renewal, created.
  - Tabs:
    - Overview: features and limits.
    - Subscribers: a table of every business on any version, with version, status, interval,
      farms, what it pays, any deal, next charge and the version it's moving to; searchable,
      sortable, CSV, a row opens the business.
    - Versions: each version with its subscribers, who made it and when, and a diff of any two.
    - History: the timeline of every console change, with who and why.
- **Editor `/plans/new` and `/plans/[key]/edit`.** A full page in sections:
  - Basics.
  - Pricing, with a live preview: monthly and yearly at one and three farms, extra farms, and VAT
    worked out by `priceOf` with Fowlex's VAT now.
  - Farms and limits.
  - Features: a checklist in catalog order, core ones fixed on.
  - Trial.
  - Visibility and default.

  A sticky bar shows what's changed, with Save. Saving a change businesses are on opens the
  **move sheet**:
  - every affected business, with what it pays now and on the new terms, priced by `priceOf` with
    its own interval, farms and deal;
  - the total monthly change;
  - Now, At renewal or Never;
  - a reason.

**States.**

- Skeleton cards and table rows while loading.
- Calm empty states (no plans yet, nobody on this plan, no history yet).
- An error says what happened, with Try again.

**Permissions.**

- `plans.edit` adds, edits, shows or hides, reorders and archives.
- `subscription.change` (billing) reads everything, with the edit actions hidden.
- Anyone else gets a 404 for the page and a 403 from the API.

**Taken from.**

- **Stripe** Products: a catalog with prices, a product page with its prices' history, and
  archiving instead of deleting.
- **Paystack** Plans: subscribers per plan, with the amount each pays.
- **Linear**: a diff view between versions, and keyboard reordering.
- **Ramp**: consequences shown in figures before confirming.

### Subscriptions

**Jobs.**

- **Daily (billing):** see who's past due, in grace or read-only, and whose trial ends this week. Open each one, and nudge, extend or move a charge.
- **Weekly:** check what renewals will bring in, and which have no card.
- **Monthly:** read MRR by plan, interval or deal, and export it.

**Audit of the old page.**

- **Few filters.** Status chips (half without counts) and a name search; nothing by plan, version, interval, dates, amount, deal or card.
- **Not a real table.** Rows couldn't be sorted, columns couldn't be chosen, and there was no CSV.
- **A dead end.** "Change one on its business's page": nothing could be done from the list.
- **Missing details.** A row showed no plan version, card or deal, and nothing priced the upcoming charge.
- **Nothing in bulk.** No bulk changes, and no view of the renewals coming.

**Layout.**

- **`/subscriptions`, tabs Subscriptions | Renewals, next 30 days.**
- **Subscriptions tab.**
  - A strip that follows the filters: subscriptions, paying, monthly revenue, a month per paying business, on trial.
  - Views with counts (themselves narrowed by the filters): All, Active, Trialing, Trials ending in 7 days, Past due (past due and grace, as the dashboard counts), Grace, Read-only, Paused, Cancelling, Cancelled, Deal ending soon (14 days).
  - Filters in the address: plan, version (once a plan is chosen), status, interval, and under More: next charge from and to, monthly amount at least and at most, deal, card. The filters on show as removable chips.
  - **The table:** business, plan and version (with any change waiting for renewal), status, interval and farms, a month (with its deal), each period, next charge (or the trial's end), card. Columns, density, CSV, 50 a page.
  - **Bulk:** tick rows (j/k to move, x to tick, Enter to open, / to search), then Export, Extend trials or Move next charge. Each one is audited with the reason, and the ones that can't change are named with why.
- **The panel** (`?open=<business>`, beside the list):
  - status, plan, interval and farms;
  - the **next charge priced as it'll be charged** (`quoteFor` at that moment, with any change waiting for renewal), with its parts;
  - the facts (a month, period end, trial end, card, deal, cancelling);
  - every 4.12 action (`SubscriptionAdmin`: plan, dates, free months, pause or resume, cancel, refunds, checking waiting payments);
  - payments, invoices, and its history.
- **Renewals tab.** What the next 30 days will charge (VAT included), how many renewals, and how many have no card; a bar per day; each day's renewals priced as `chargeDue` will price them (the plan, interval and farms waiting for that renewal, a deal still in force then). Each one opens its panel.

**States.** Skeleton strip and table rows while loading. While filters change, the old rows stay dimmed rather than jumping. Empty states teach, and errors say what happened.

**Permissions.**

- `subscription.change` or `payments.read` reads everything.
- Changes, single or bulk, need `subscription.change`.
- Refunds need `refund.issue`; checking waiting payments needs `payments.check`.

**Taken from.**

- **Stripe** Subscriptions: filters by plan, status and dates, and a side panel with the upcoming invoice.
- **Chargebee and Stripe Billing:** renewals by day.
- **Linear:** j/k, x and bulk bars.
- **Ramp:** bulk actions that name the rows they skipped, and why.

### Withdrawals

**Jobs.**

- **Several times a day (treasury):** decide what's flagged, riskiest first in attention but oldest first in order. Approve the plainly safe ones together; call the owner about the rest.
- **When a transfer fails:** read why, ask Paystack where it is, and send it again once the bank is fixed.
- **In an incident:** freeze every business, or one business (a dispute, a stolen phone), and unfreeze it after.
- **Now and then:** change a country's limits.

**Audit of the old page.**

- **One long scroll.** The review queue, the freeze form, the latest 50 and the limits were stacked panels, with no tabs and no counts.
- **Codes, not reasons.** "First withdrawal", "Large amount": nothing said large against what, or what was new about the device. A bank account changed two days before wasn't shown at all.
- **No sense of size.** Nothing said how many waited, how much money, or for how long.
- **Thin decisions.** An inline "Why" box and two buttons on every row, with no consequences, no detail, no history and no Paystack status.
- **Dead ends.** Failed transfers couldn't be sent again; freezing a business needed its raw id pasted in; no paging past 50 and no CSV.

**Layout.**

- **`/withdrawals`, tabs Queue | Freezes | Limits.** A banner on every tab while everything is frozen.
- **Queue tab.**
  - **Needs a decision now:** how many and how much money waits, how long the oldest has waited, and the queue split into high risk, to check and low risk. Calm and green when nothing waits.
  - **Money in motion:** with a second owner, on the way to banks (sent to Paystack, not confirmed), failed or returned this week (not yet sent again).
  - **Views with counts:** Awaiting review (oldest first), Awaiting second owner, Processing, Paid, Failed, Reversed, Rejected or expired, All.
  - **The table:** business and who asked, amount, why it's flagged (the risk level and its strongest reason in words, "+ N more reasons"), the bank, how long it has waited, status (and whether it's a retry or was sent again). Sort, columns, density, CSV, keyboard, 50 a page from the server, with Previous and Next.
  - **Bulk:** tick rows and **Approve low-risk**. It is locked, with why, when nothing ticked is low-risk. It counts the ones it will approve, and the sheet names each with the total money that leaves wallets; anything else ticked is left alone, and said so.
- **Risk, in plain words** (`riskOf`, src/lib/wallets/withdrawal-desk.ts), each signal weighed:
  - "To a bank account never paid before, changed 2 days before" (only where money went elsewhere before: the first account isn't a change);
  - "10× their usual (₦120,000)" (against the business's paid withdrawals in 180 days), else "Above the amount Fowlex reviews";
  - "Several asked for within an hour";
  - "From an Android phone they haven't used before";
  - "Their first withdrawal".

  The total makes it high (4+), check (2–3) or low.

- **The panel** (`?open=<withdrawal>`, beside the list):
  - why it's flagged and what to do ("call the owner before it goes");
  - where it goes (the business, who asked, the bank account and name, the amount, the charges, what leaves the wallet, what's left besides, the reference to copy);
  - Paystack (the transfer's state in words, its code, what went wrong, links between a failed one and its retry, **Ask Paystack now** while it's on its way);
  - what happened (asked, a second owner, Fowlex's decision, sent, paid, failed or returned, closed, sent again).
  - **Actions:** Approve and send, or Reject, each a ConfirmSheet with the money in figures and a reason (the owners see a rejection's reason). A failed one: **Send again**.
- **Send again** (`retryWithdrawal`), for a passing failure only (the bank down, a timeout): a new withdrawal for the same amount to the same account, held again and sent, once (the failed one names its retry). Refused while frozen, if the bank account changed since, or if the wallet no longer holds it.
- **A failure of the account itself** (`accountProblem`: invalid, a name that doesn't match, closed, dormant): no Send again, since the same account would fail again. The panel says plainly that the owners must fix their bank account first, and **Email the owners** (`remindBankFix`, audited) resends the failure email with that step added.
- **Freezes tab.** Every business (the state, who froze it, when and why; one button) and frozen businesses (each with its reason and Unfreeze), plus **Freeze a business** by name, owner or email. Freezing everything says, in figures, what stays held and what's already with Paystack and still lands. Each change has a reason and an Undo toast.
- **Limits tab.** Per country: least and most at once, most in 24 hours, the amount Fowlex reviews above, and how many in an hour before review, each with what it does. Why and Save show only once something changes, with Discard.

**States.** Skeletons for the summary, the cards and the table. Dimmed rows while a view loads. Empty states say what shows there. Errors stay in the sheet that caused them.

**Permissions.**

- `payments.read` reads everything.
- Approving, rejecting, approving in bulk, sending again and asking Paystack need `withdrawal.review`.
- Freezes and limits need `withdrawals.freeze`.

**Taken from.**

- **Stripe Radar:** a risk level with its reasons in words, and the review queue.
- **Ramp and Brex:** approvals that state the money and the consequences, and bulk approval limited to what policy allows.
- **Mercury:** the money waiting, said first.
- **Linear:** j/k and x.

### Deals

**Jobs.**

- **When a deal is agreed (sales, support):** find the business, set a percentage off or a fixed price, which payments it's for and how long, and see what the business will pay before confirming.
- **Weekly:** see what ends in the next 14 days, and extend it or let it end.
- **Monthly (finance):** read what deals cost Fowlex a month and in all, month by month, and export it.
- **When asked why:** open a deal's history (who agreed it, each change, why) and the payments it discounted.

**Audit of the old page.**

- **Active deals only.** Scheduled and ended deals weren't listed at all.
- **No views, filters, search, sorting, CSV or paging.**
- **Not the cost.** Nothing said what a deal forgoes a month or has forgone in all.
- **A dead end.** "Agree or end one on the business's page": nothing could be done from the list, dates couldn't be moved anywhere, and the agree form showed no price before and after.
- **No history.** A deal's changes and the payments it discounted weren't shown.

**Layout.**

- **`/deals`**, with **Agree a deal** in the header.
- **A strip:** active deals, forgone a month (active deals, before VAT, yearly ÷ 12), forgone in all (what payments were discounted), and ending in 14 days.
- **Forgone by month:** a bar for each of the last 12 Lagos months, with the year's total.
- **Views with counts:** All, Active, Scheduled, Ending in 14 days, Ended.
- **Filters in the address:** kind and which payments it's for (shown as removable chips), plus a search by business or reason, run on the server.
- **The table:** business (its plan and interval), deal (in words, and which payments), dates, state, forgone a month, forgone in all, and agreed by (off by default). Sort, columns, CSV and the keyboard; 50 a page from the server.
- **The panel** (`?open=<deal>`, beside the list):
  - its terms, dates, who agreed it and why;
  - the payments it discounted;
  - its history: agreed (or agreed replacing the one before), dates moved, replaced by a new deal, ended early, each with who and why.
  - **Change dates:** the start, while it hasn't started, and the end (a day, or until changed).
  - **End now:** the confirm says what they'll pay from the next charge instead, in figures from `priceOf`.
- **Agree a deal** (`?agree=1`, or `?agree=<business>`):
  - business search, then what it's on now (its plan, interval, farms and current deal);
  - a percentage off or a fixed price, monthly, yearly or both, and a start (empty: today) and an end, or until changed;
  - **before and after:** monthly and yearly, with no deal, now, and with this one, VAT included, and how much less or more, all from `priceOf`;
  - the consequences in words ("Green Acres pays ₦96,750 a month from their next charge, instead of ₦0"; "it replaces their deal now");
  - a reason.

**States.** Skeletons for the strip and table. Dimmed rows while a view loads. The confirm button stays locked, saying why, until the business and terms are complete. Errors stay in the sheet.

**Permissions.** Everything needs `deal.create`, as the nav does. Agreeing, moving and ending are audited (`deal.create` with the kinds `create`, `replace`, `dates` and `end`).

**Taken from.**

- **Stripe** coupons: what a discount has cost, and its redemptions.
- **Chargebee:** a price preview before a discount is applied.
- **Linear:** views with counts.

### Support

**Jobs.**

- **All day (support):** work through what's due first; take a message or hand it on; answer it, or note what was checked for the team; resolve it.
- **When it's about money or a bug:** see the business beside the message (plan, subscription, where they were, their other messages), and look as the business to see what they see.
- **Weekly:** keep the saved replies current; see what's late and what's tagged.

**Audit of the old page.**

- **A list, not an inbox.** One list sorted by status, with Open, Answered and Resolved chips and a search. There were no queues for "unassigned" or "mine", no counts, no unread state, and no way to see what's due.
- **No targets.** Nothing said how long a person had waited, or which messages were late.
- **Thin triage.** "Take it" or "let it go" only: it couldn't go to someone else. No priority, no tags.
- **Notes looked like replies.** Notes were in their own list below the thread, so nothing showed when a note was written beside the conversation.
- **No saved replies, no keys.** And each message opened on its own page, away from the list.
- **One way only.** The person couldn't write back from the app: a reply went by email, and Answered meant nothing could come back.

**Layout.**

- **`/support`, tabs Inbox | Saved replies.** A row at the top says how many are open, late, due within the hour, unassigned and resolved today.
- **Inbox:**
  - **Queues across the top, each with a count:** Unassigned, Mine, Open (the default), Waiting on the business, Resolved, All.
  - **The messages:** Fowlex's queues come in the order they're due (`slaOf`), the rest newest first.
    - Each row shows the person and business, the topic, the last words ("You:" when it was us), the timer ("Due in 2h 15m", amber when close, "Late by 1h 30m" in red), the priority (unless normal), tags, and who's on it.
    - Unread rows are bold, with a dot: the person wrote since you last read it.
  - **Filters:** search (number, business, person, words; on the server), priority and tag. 50 a page from the server.
  - **One message, beside the list on wide screens and in a sheet on narrow ones:**
    - **Header:** number, status, timer and topic, then three pickers: On it (anyone on the support team, or nobody), Priority (urgent, high, normal, low), and Tags (add and remove). Resolve, or Open again.
    - **About the business:** a band with the person, role, business (a link), plan and subscription, and **Look as this business**. More shows the email, the page they were on, the app and browser, their screenshot and their other messages.
    - **The timeline:** their messages, our replies, and the team's notes, in time order. Notes are amber, with a lock and "Internal note".
    - **The composer:** Reply or Internal note, never mistaken for each other.
      - A reply is white, says it's "Emailed to … and shown in their app", and offers Saved replies, Send reply and Send and resolve.
      - A note is amber, says it's "Never sent to …", and has Add note.
      - ⌘↵ sends.
  - **Keys:** j/k move and open, Enter opens, r reply, n note, e resolve, a take it, / search, Escape close. Typing in a box is never a command.
- **Saved replies:** the most used first, with how often each was used and who last changed it. Add, Change and Remove. `{{name}}`, `{{business}}`, `{{number}}` and `{{agent}}` are filled in when one is used.
- **Reply targets** (Settings, for now beside the support contacts): hours per priority (defaults 1, 4, 8 and 24). A higher priority can't be slower than a lower one. Each change needs a reason and is audited.
- **The person's side:**
  - Help in the app shows a badge for new replies, and "Your messages (2 new)".
  - Your messages marks new replies ("New reply") and marks them read.
  - Each conversation has **Write back**, which reopens it as Fowlex's turn and restarts the timer.

**Data.**

- `SupportRequest` gains:
  - `priority` and `tags`;
  - `firstResponseAt`;
  - `awaitingSince`: when it became Fowlex's turn; the timer runs from it, and it's cleared by a reply;
  - `seenBy`: per staff member, for unread;
  - `personSeenAt`: for the person's badge.
- New `SupportMacro` model, and `PlatformSettings.supportSla`.
- Migration `2026-12-29-support-desk` fills these for older messages. It sets the timer only where the person wrote last on an open message, and is safe to run again.

**Permissions.** Everything needs `support.reply`. Each change is audited: status, assignee, priority, tags, notes, replies, saved replies, and reply targets.

**Taken from.**

- **Front:** queues, assigning to anyone, notes set apart in amber on the same timeline, and saved replies with variables.
- **Intercom:** the business beside the conversation, and the person writing back in the app.
- **Zendesk / Help Scout:** reply targets by priority, counted down in the list.
- **Linear:** j/k and one-letter commands.

### Messages (with 7.11: What's new and notices)

**Jobs.**

- **When something ships (product, support):** tell businesses what's new with a few slides and pictures, shown once in the app and, if it matters, by email.
- **When something's wrong or due (support, treasury):** put up a calm notice with a link to the screen that helps, for the businesses it touches, then take it down.
- **After (everyone):** see how many it reached, saw it, put it away, clicked, and opened the email.

**Audit of the old page (7.8).**

- **One form and one list.** A message was only a title and words: no pictures, no slides, no link.
- **Not enough audience.** It could go to everyone, one plan or one business, with no states, several plans or several businesses, and no owners-only.
- **No drafts or schedule states,** and no preview.
- **No edit or duplicate.** Once sent it couldn't be changed or copied.
- **Stats were dismissals only.**
- **The app showed both kinds the same way:** a card with Got it.

**Studied: Pickriders' announcements** (admin console and its apps, read-only).

- **Copied:**
  - per-person receipts on the server (seen, put away, acted on), counted once each;
  - a screen picker for in-app links, so nobody types paths;
  - a live preview;
  - never interrupting more than once;
  - calm copy.
- **Improved on:**
  - they paste image URLs: here pictures upload (shrunk, to Blob);
  - they show one card: here, slides with dots;
  - their preview is phone-only and drawn separately from the app: here the preview uses the app's own components and the real email layout;
  - their audience is one app: here, plans, states, businesses, and owners or everyone;
  - editing there wipes the stats: here, stats are kept.

**Layout.**

- **`/messages`:**
  - **Views with counts:** All, Drafts, Scheduled, Live, Ended.
  - **Search by title,** server paging.
  - **Each row:** kind (a sparkle for What's new, a megaphone for a notice), title and audience in words; state; when; seen; clicked; emails opened ("of 200 · 45%").
  - **New message** in the header.
- **The editor** (`/messages/new`, `/messages/<id>`), with the preview beside it, sticky on wide screens:
  - **What it says:**
    - What's new or notice, and the title.
    - **What's new: slides (1 to 6),** each with:
      - a picture (uploaded, shrunk first, with "what it shows" for screen readers; Replace and Remove);
      - a title and a line or two;
      - move up and down, remove; Add a slide.
    - **A notice:**
      - its words and a picture;
      - a link: none, a screen in the app by name (`LINK_SCREENS`), or an https address, with the link's words.
  - **Who it's for:**
    - every business, plans (several), states their farms are in (several), or named businesses (found by name, owner or email);
    - and everyone on the team or owners only;
    - "Reaches 118 people in 42 businesses now", counted as it's chosen.
  - **When:** starts when published or at a time (Lagos time); ends at a time or when taken down; "Also email them when it starts" (once).
  - **Preview:** Phone (390 wide), Computer, and Email. Phone and Computer are the app's own `WhatsNewCard` and `NoticeBanner`; Email is the real email rendered by the email layout.
  - **Actions:** Save draft, Publish now or Schedule; Save changes (a live message's start stays); Take it down (with a reason, and the consequences in figures); Duplicate (a new draft); Delete draft (drafts only).
  - **Once published:** reaches, seen, put away, clicked, emailed, emails opened.
- **The app:**
  - **What's new:** a sheet (a bottom sheet on phones), shown once.
    - The slides swipe on a phone (the strip snaps to each slide), with arrows either side on a computer, and ← →.
    - Dots say where you are and jump to a slide. Next, then Got it on the last slide.
  - **Notices:** calm banners at the top of the page, with the picture beside the words (above them on a phone), the link, and Got it.
  - Seeing, putting away and following a link are each told to Fowlex once. A visit from Fowlex's staff (look as) never records them.

**Data.**

- **`Announcement` gains:**
  - `slides` (picture, title, words);
  - `image` and `link` for notices;
  - `publishedAt` (null is a draft);
  - an audience with `planKeys`, `states`, `businessIds` and `people`;
  - `email`, `emailsOpened` and `copiedFrom`.
- **New models:**
  - `AnnouncementReceipt` (per person: `seenAt`, `dismissedAt`, `clickedAt`, each set once);
  - `AnnouncementEmailOpen` (one per message and person, by a hash, so no address is kept).
- **Migration `2026-12-30-messages`:**
  - moves 7.8's messages to the new audience;
  - marks them published, and makes a What's new one slide;
  - turns the old dismissals into receipts;
  - only touches the old shape, so it's safe to run again.
- **Pictures:** in Blob under `messages/`, served publicly from `/api/public/messages/images/<id>`. Emails show them, and mail apps don't sign in. Only Fowlex's own pictures are kept there. The console reaches them through its own host's route.
- **Emails:**
  - the email layout gains an `image` block and an open pixel (`/api/public/messages/opened/<id>/<token>`);
  - one that starts now is sent at publish;
  - a scheduled one is sent by the daily 09:00 Lagos job on the day it starts (the Hobby plan's crons run daily).

**Permissions.** `messages.send` for the console. Every change is audited: `draft`, `publish`, `edit`, `end` (with a reason), `duplicate` and `delete`. The app's routes are open to a read-only business (`/api/announcements`).

### Settings

**Jobs.**

- **Rarely, and carefully (finance, the owner):** the company's details and VAT on invoices; what happens when a renewal is refused; how long data is kept; Paystack's and Fowlex's fees.
- **Support:** the contacts businesses see, the reply targets, the saved replies.
- **When something looks off:** who changed this, when, and why.

**Audit of the old page.**

- **One long page:** billing settings, then support contacts, then fees, in panels.
- **Saving was inconsistent:** billing was one form across unrelated settings; support contacts asked no reason; fees each asked their own.
- **No history:** nothing said who changed a value or when, and there was no history to read.
- **Things that couldn't be set:** retries were fixed in the code (1, 3 and 5 days); email and session rules weren't shown at all.
- **No guard:** nothing stopped leaving with changes unsaved.

**Layout.**

- **`/settings`, sections down the side** (a row of tabs on a phone), each in the address (`?section=`). Each section saves on its own.
  - **Company and tax** (`plans.edit`): company name, address, tax number, VAT on or off, VAT rate.
  - **Billing** (`plans.edit`): retries after a refused renewal (1 to 4 days, each later than the one before, added and removed), grace days, and the days data is kept once a business only reads.
  - **Fees** (`plans.edit`): the fee schedules, saved as before with a reason.
  - **Support** (`support.reply`): contacts (now with a reason), reply targets by priority, and the saved replies (a count, managed in Support).
  - **Email:** the sender and reply-to (server settings, shown as they are), whether sending is on, and **Send me a test email**.
  - **Security:** the console session rules (30 idle minutes, 30 days "keep me signed in"), and how signing in works, with a link to Staff for each person's sessions, passkeys and authenticator. Phase 8 owns those, so nothing here changes them.
  - **Features** (`plans.edit`): Fowlex-wide switches above every plan (see Features below). It replaced the Market placeholder, whose off is now the `market` switch.
- **In every section:**
  - Each value says **who changed it last and when** ("Changed by Sade, 3 Dec 2026"), worked out from the admin audit log, field by field.
  - Once something changes, a **Changes not saved** bar asks why, with Save and Discard changes.
  - Each section's **History** lists each change: who, which values in words, why and when.
- **Unsaved changes:**
  - Choosing another section asks "Leave without saving?" (Keep editing, or Leave without saving).
  - Closing the tab, the browser asks too.
  - Every form tells the page when it has changes, the fee forms and support panels included.

**Data.**

- **`PlatformSettings.retryDays`:** dunning reads it (`retryDays`, defaults 1, 3 and 5) instead of a constant.
- **Audit kinds:** sections are audited as `company_tax` and `billing_rules`; `billing_settings` from before is still read in the history.
- **No migration:** a missing `retryDays` reads as the defaults.
- **`PlatformSettings.featureSwitches`:** key → `{ on }`, missing is on. Migration `2026-12-31-feature-switches` writes the market's off across (it was fixed in the old page's code, never saved, so there was no field to remove), only when it was never saved.

**Features.**

- **Why:** a plan says what a business may use; this pauses a feature for every business at once, whatever its plan, during an outage, a Paystack problem or a staged launch.
- **The list** (`src/lib/plans/switches.ts`): **In plans** (every non-core feature; core features have no switch) and **Fowlex-wide** (the market). Each row has its toggle, its plain name, one line on what turning it off does, how far it reaches ("On Growth and Pro: 12 businesses", from the plan versions businesses are on, closed ones aside; every business for a Fowlex-wide one, or while no plans exist), and "Changed by … on …". The side tab counts what's paused.
- **Turning one off** asks first ("Pause Payroll?"): who will see "Paused by Fowlex for now" and the API's "Fowlex has paused this for now. Your records are safe.", what turning it off does, that nothing is deleted, and why (at least 10 characters). It saves at once. **Turning one back on** is a change like any other section's: Changes not saved, why, Save. Both count as unsaved for the leave guard.
- **Saving** (`PATCH /api/settings/sections/features`, `saveFeatures`): only the switches named, each a catalog key and on or off; audited (`adminAction`, `plans.edit`, kind `feature_switches`, before and after of the changed switches), so History reads "Tunde turned Payroll off, Market off".
- **What businesses see:** `entitlementsOf()` drops a paused feature (`paused` on the entitlements), whatever the plan or a per-business override says, so `requireFeature` answers 403 `feature_paused`, `<RequireFeature>` shows the calm paused panel (no See plans: upgrading wouldn't help), the nav's lock says "paused by Fowlex", `everyBusiness({ needs })` skips it, and the billing page's and sign-up's plan cards neither list it nor recommend a plan for it. The business page's Features and limits marks it "Paused by Fowlex". Pages read entitlements through the session cache, so a page may show it for up to five minutes; the API refuses at once.

**Permissions.**

- The page needs `plans.edit` or `support.reply`, and each section shows only to the role that may change it.
- Saving checks the same permissions on the server.

### Audit (7.12)

**Jobs.**

- **When something looks wrong:** who changed this, when, from where, and why.
- **Tracing:** everything one person did, everything about one business or record, and everything one action did, including what it changed in the business's own records.
- **Answering an auditor:** a page they can filter, search and export.

**Audit of the old page.**

- It showed raw JSON ("{"priceKobo":1} → {"priceKobo":2}") in a cut-off column.
- At most 500 rows, read all at once and searched in the browser.
- Filtering by business meant pasting its id.
- No views, no way to open a row, and nothing linked to the person, business or record.
- Rows didn't say which request wrote them.

**Layout.**

- **Views with counts:** Everything, Changes, Sign-ins, Risky (the changes `RISKY` lists).
- **Filters, all in the address:**
  - Days (any day until chosen).
  - Person.
  - Action.
  - Business, found by name.
  - Record, request and business arriving from a trace; each shows as a chip you can clear.
- **Search:** names, emails, reasons, kinds, records, addresses and request ids.
- Saved views keep any mix of filters.
- **Rows in words:** "Sade Admin changed the billing settings", "who@x.ng failed to sign in (password)", "Ada Obi refunded a payment (partial) for Harbour Birds". A kind with words of its own replaces the permission's words, since Settings is done under `plans.edit`. The reason sits under the sentence, the record has its own column, and From shows the device in words ("Chrome on macOS") and the address.
- **A row's panel:**
  - **What happened, and when.**
  - **Why:** the reason.
  - **Who:** links to their staff page and to everything they did.
  - **The business:** links to its page and to everything about it.
  - **The record:** links to its page when it has one (a message, a guide, a support thread, a staff member, Settings) and to everything about it.
  - **From:** the device, the address and the full user agent.
  - **The request id:** with a copy button.
  - **Before and after, side by side** (stacked on a phone): the JSON in colour, with each changed field's lines marked red before and green after, and a copy button on each.
  - **The same action:** the other rows it wrote (a link to them all), and what it changed in the business's own records, read from the activity log by the same id ("Changed billing payment “FWX-2026-000012” (refundedKobo)").
- **Paging:**
  - From the server, 50 a page, with the total ("1–50 of 1,240").
  - Next follows a cursor (the last row's time and id), so new rows arriving don't shift the pages; Previous goes back to the cursor it came from.
  - A page opened from a link goes by its number.

**Data.**

- **`AdminAudit.requestId`:** the console request's `opId` (`currentOp()`), written by `adminAction` and `logAdminEvent`.
  - Every row one request writes shares it, as do the business's activity-log rows it changed.
  - Rows from before have none: the panel says so. Nothing to migrate.
- **Indexes:**
  - `AdminAudit {target.type, target.id, at}` and `{requestId}`.
  - `AuditLog {opId}`, for the trace.
- **The device and address** were already kept (`ip`, `userAgent`).

**API.**

- **`GET /api/admin/audit`:**
  - Takes `view`, `admin`, `action`, `business`, `type`, `record`, `request`, `q`, `from` and `to`, then `cursor` or `page`, and `size` (50 by default, at most 200).
  - Returns `rows` (without the values), `total`, `size`, `page`, `next`, `counts` and `staff`.
- **`GET /api/admin/audit/[id]`:** one row with `before`, `after`, `sameRequest` and `records`.
- Both need `audit.read`.

**Speed.** A test fills the log with 10,000 rows and checks that the first page, with its total and the views' counts, comes back in under a second.

**What's new (from 7.11).** The sheet has a × at the top and Skip beside the dots before the last slide, so a phone always has a way out. Both put it away, like Got it.
