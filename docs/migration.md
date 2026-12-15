# Moving a database onto a new release

Data changes ship as migrations (`src/lib/migrations`, see CLAUDE.md). Each runs once per database,
when `dev` deploys (the dev database) or `main` deploys (production), before indexes are built. A
pull request's preview never changes a database: it shares dev's, so its migrations wait until it
reaches `dev`.

This is the checklist for production, and for any release whose migrations reshape data (the
platform's phase 1: businesses, record levels, memberships). Dev goes first, the same way, so
production only ever runs what dev already ran.

## Before

1. **Everything is on dev and works.** The release PR (`dev` → `main`) is green, and dev has been
   used with the new code for at least a day: sign in, open every page, record a log, a sale, an
   expense and a payment.
2. **See what will change.** Point `MONGODB_URI` at production in a local `.env.local` (from the
   password manager; never commit it), then:

   ```sh
   yarn db:migrate --dry-run
   ```

   It lists each migration production hasn't had and what it would do, changing nothing. Read it:
   the numbers should match what dev's run did, scaled to production's data. Anything surprising,
   stop and ask.

3. **Back up.** In MongoDB Atlas, take an on-demand snapshot of the production cluster and wait for
   it to finish. Note its time.
4. **Take the numbers.**

   ```sh
   yarn db:snapshot > before.json
   ```

   Live records per collection and the money in the books (invoiced, paid, spent, payouts, stock).
   Keep the file with the release notes.

## Deploy

5. Merge the release PR. Vercel's build runs `yarn db:migrate`, then `yarn db:indexes`, then the
   build. Watch the build log: each migration prints what it did, ending in `ran` or `already done`.
   A failed migration stops the build, so the old version keeps serving; nothing half-done goes live.

## After

6. **Check the numbers.**

   ```sh
   yarn db:snapshot --compare before.json
   ```

   It prints any collection whose live records changed in number, and any money that moved. The
   only differences allowed are records a migration says it adds (`migrations`, `auditlogs`,
   `businesses`, `accounts`) and those its dry run listed (the levels repair, for one, removes stray
   duplicates on a database where they exist). Anything else is a fault: roll back.

7. **Use it.** Every owner signs in, the Overview shows last month's numbers as before, invoices
   keep their numbers, and the next invoice takes the next number.
8. **Run it again, to be sure.** `yarn db:migrate --dry-run` now says every migration is
   `already done`.

## Rolling back

If step 6 or 7 fails:

1. In Vercel, promote the previous production deployment (Deployments → the last good one →
   Promote). The old code serves again at once.
2. In Atlas, restore the snapshot from step 3 to the production cluster (Backup → the snapshot →
   Restore, to the same cluster). Everything written since the snapshot is lost, so do it quickly
   and tell the farm what to re-enter.
3. `yarn db:snapshot --compare before.json` should now report nothing.
4. Write down what went wrong, fix it on dev, and start again from the top.

## When a migration fails

A failed migration is recorded as `failed` (in the `migrations` collection, with its error) and is
run again on the next deploy. Migrations are written to be safe to re-run: fix the cause, deploy
again. Two deploys at once never both run one: the second waits for the first.

## Opening the wallets (once per database, after 2026-12-26-balance-history)

The wallets take Fowlex's Paystack money in through a one-time console action, not a migration: a
migration can't rely on calling Paystack at build time. Order, on dev first and then production:

1. **Deploy.** `2026-12-26-balance-history` copies the farm's old Paystack balance book into the
   platform wallet's ledger as `imported` history (original dates, no balance moves). Check it
   first with `yarn db:migrate --dry-run`: it says how many entries it would import.
2. **Look before opening.** In the console, open **Treasury** (`/treasury`). Paystack's live
   balance is shown beside the platform wallet; before opening they differ. Nothing is waiting for
   Paystack (use **Check all** if anything is).
3. **Open the wallets.** As a super admin, give a reason and press **Open the wallets**. It reads
   Paystack's live balance, sets the platform wallet to it, and opens the wallet of the business
   that kept the Balance page (found by its PaystackAccount and book, never by name) at that
   balance less what businesses' wallets already hold. The label is "Opening balance: money in
   Paystack before wallets". It's audited (`wallet.correct`, kind `opening`) and refuses to run twice.
   It refuses when more than one business kept a book in that mode.
4. **Check.** Treasury shows a ₦0 difference and Fowlex's own at ₦0, and that farm's wallet holds
   the old balance. From now on, money put into Fowlex's Paystack shows as `funding` on the platform
   wallet: daily, on every webhook, and on **Check Paystack now**.

Do this soon after the deploy. Until it's done, the platform wallet doesn't mirror Paystack, and
refunds of subscriptions aren't held on it. Test keys and the simulator have their own (test)
wallets: opening on dev doesn't open production's live ones.
