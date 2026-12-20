# Backups and restoring

Fowlex keeps every business in one MongoDB Atlas cluster. Backups are Atlas's; this page says how
to have them, how to restore the whole database, and how to put **one business** back to a moment
in time without touching anyone else's records.

## 1. Have backups

Atlas's backups depend on the cluster's tier:

| Tier       | What Atlas keeps                                  | Point in time                         |
| ---------- | ------------------------------------------------- | ------------------------------------- |
| M0 (free)  | Nothing                                           | No                                    |
| Flex       | A daily snapshot, kept a few days                 | No                                    |
| M10 and up | **Cloud Backup**: snapshots on a schedule you set | **Yes, with Continuous Cloud Backup** |

For production, use an M10 (or larger) cluster with Continuous Cloud Backup on. It's Atlas's own
paid feature; there's no free way to restore to the minute.

1. Atlas → your project → the production cluster → **Backup**.
2. Turn on **Cloud Backup**, then **Continuous Cloud Backup** (point-in-time restore).
3. **Backup Policy**: keep hourly snapshots for 2 days, daily for 7, weekly for 4, monthly for 12
   (or what you can afford), and a **restore window** of 7 days (how far back to the minute).
4. Turn on the alert **Backup → Snapshot failed** (Atlas → Alerts) to your email.

Before every production deploy, also take an on-demand snapshot (docs/migration.md).

## 2. Restore everything (the whole database)

Only for a disaster that hit every business (a bad migration, the cluster lost).

1. Put Fowlex in maintenance: the console → Operations → maintenance banner, so nobody records
   anything that would be lost.
2. Atlas → the cluster → **Backup** → **Restore** → choose a snapshot, or **Point in Time** and the
   minute before the trouble.
3. Restore **to the same cluster** (it replaces everything) or to a new cluster and point
   `MONGODB_URI` in Vercel at it, then redeploy.
4. Check: sign in, open a few businesses, and compare `yarn db:snapshot` with the numbers you
   expect. Then take the banner down.

Money that moved after the restore point is still in Paystack: run Treasury → Reconcile and Check
Paystack now in the console, and look at any differences.

## 3. Restore one business (the usual case)

A business deleted records by mistake, or Fowlex deleted its data (retention) and it wants it back.
Everyone else carries on: their records are never read or written.

### 3.1 Make a restored copy beside production

1. Atlas → the production cluster → **Backup** → **Restore**.
2. Choose **Point in Time** (the minute before the mistake) or a snapshot from before it.
3. Restore to a **new cluster** (Atlas → **Restore to a different cluster**; an M10 for an hour or
   two costs little), never to production. Call it `restore-<date>`.
4. When it's ready, add a database user for it (read-only is enough) and copy its connection
   string: this is the **copy's URI**.

### 3.2 Find the business

In the console, open the business: its id is in the facts (Business ID). If the business was
deleted, search the copy instead (Atlas → the restored cluster → Browse Collections → `businesses`).

### 3.3 Dry run

On your computer, with production's URI in `.env.local` as `MONGODB_URI` (from the password
manager; never commit it):

```sh
yarn restore:business --from "<the copy's URI>" --business <businessId>
```

It reads the copy and production, and changes nothing. It prints, for each kind of record, how many
the copy has (then), production has (now), how many it would put back (missing now, or changed
since), and how many were made since the copy. Read it. Anything surprising, stop and ask.

### 3.4 Put it back

```sh
yarn restore:business --from "<the copy's URI>" --business <businessId> --apply
```

- Each of the business's records in the copy goes back exactly as it was then.
- Records it made since the copy stay. To make it exactly as it was, removing those too, add
  `--exact` (ask the owner first: it loses what they did since).
- A deleted business is opened again; a live one keeps its own record (its plan and billing are
  today's).
- Sign-in accounts that are missing are added back; existing ones are never changed.
- Invoice, batch and other numbers only ever move up, so nothing is numbered twice.
- **Never put back:** money that moved through Paystack (collections, payouts, the wallet and its
  ledger, withdrawals), the subscription, the withdrawal bank account and PINs, and support visits.
  Those are today's truth. After a restore, run Treasury → Reconcile in the console.

Running it again changes nothing more. When you're done, **terminate the restored cluster** in Atlas
so it stops costing money, and note in the business's private notes (console) what was restored,
from when, and why.

## 4. The drill

`src/lib/backups/restore.test.ts` runs the restore against the in-memory database on every pull
request: a business is deleted after a copy is made, and the restore brings back its records as
they were, without touching another business. Do the real drill twice a year on dev: restore dev's
cluster to a new one, delete a test business on dev, and put it back with the steps above.
