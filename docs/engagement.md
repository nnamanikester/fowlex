# Every day on Fowlex (Phase 12)

Phone notifications, the daily log reminder, the weekly email, the Today screen, and how often farms use Fowlex.

Bring people back daily: reminders only as phone notifications (never email), a weekly email with
the farm's week, and a summary screen that taps through to everything.

- Phone notifications (12.1, `src/lib/notify/`): web push to the installed app (Android; iPhone from
  iOS 16.4 once on the Home Screen; desktop browsers). Keys in `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/
  `VAPID_SUBJECT` (none set: nothing is sent, and My account says so). One `PushDevice` per
  subscription (the account's, not a business's; moves to whoever allowed it last; dropped on a 404 or
  410 from the push service). `notify(accountId, { kind, title, body, url, tag }, { timeZone })` is
  the one way to send: it honours the person's choices (`Account.notify`: `log` on by default) and
  quiet hours (`quietFrom`/`quietTo`, "HH:MM" in the business's time, default 21:00 to 06:00); a
  `test` ignores both. Tests swap the sender with `setPushSender`. The service worker shows it and
  opens its `url` on a tap. My account's `NotificationsPanel` turns it on per phone, sends a test
  (`RULES.notifyTestAccount`, five an hour), and sets the choices; an iPhone not yet on the Home Screen
  is shown how first. After a saved log, `NotifyNudge` offers reminders once per phone.
- Daily log reminder (12.2, `src/lib/notify/log-reminders.ts`): each farm has a "Daily log by" time
  (`Farm.logTime`, 05:00 to 12:00 in `LOG_TIMES`, default 07:00, in Settings → Farms). While the farm's
  day isn't logged (no `FarmDay`, and a batch with birds has no log covering the day), the hourly job `log-reminders` (`/api/cron/log-reminders`)
  reminds whoever logs it at that time (staff, else managers, else owners), then the farm's managers at
  16:00 and its owners at 19:00, through `notify` (so choices and quiet hours hold). Each stage is
  claimed once per farm and day (`ReminderSent`, `log:<farm>:<day>:<stage>`, kept a week); a late run
  sends only the latest stage due. It speaks of the farm once ("Is everything alright on the farm
  today? One tap if it is."), never a house or a batch. Read-only businesses are skipped. Vercel's cron runs it hourly at
  5 past (`vercel.json`; more than daily needs Vercel Pro).
- Weekly count reminder (14.2, `src/lib/notify/count-reminders.ts`, in the same hourly job): on the
  farm's count day (`Farm.countDay`, 0 Sunday, chosen on the count screen), from its log time, a farm
  that keeps counted things and made no count in the 7 days to today reminds whoever logs it to count
  what's left. Once a farm a day (`count:<farm>:<day>`), kind `log` (so the same choice turns it off).
- How often farms use Fowlex (12.5, `src/lib/admin/metrics`: `businessHabits`, `fowlexHabits`):
  days logged in the last 7 and 28 Lagos days per farm (any log covering the day, worked out from
  `DailyLog`), and days each owner opened Fowlex (`ActivityDay`, `src/models/activity-day.ts`: one
  row per business, account and Lagos day, upserted by `noteOpened` in `src/lib/usage/opened.ts` from
  `requireSession` and `requireUser`, at most once a day per server and person; never on a support
  visit or for customers; kept 90 days, deleted with the business). The console's dashboard shows
  farms with birds logging 6+ of 7 days and owners opening it 3+ of 7 days, and the farms going
  quiet (the longest without a log first; 3 days or more is worth a call), each linking to its
  business; each business's Overview shows its farms (5/7, 19/28) and owners.
- The week by email (12.4, `src/lib/notify/weekly.ts`, `weeklySummary` in the templates): Mondays at
  07:00 Lagos (`/api/cron/weekly`, Vercel's cron, `0 6 * * 1`), last Monday to Sunday against the week
  before: days logged of the days each house had birds (a note when short), birds, deaths, feed, sold
  (`orderSums`), money in (payments) and out (expenses paid), what customers owe (`invoiceAnalytics`),
  and what's coming (vaccines, sales, feed to buy), with links and a button to `/today`. To owners and
  to managers who turn it on (`Account.notify.weekly`, null follows the role: `wantsWeekly`), over the
  farms each works on; sent once per person a week (`ReminderSent`, `weekly:<business>:<account>:<monday>`);
  a business with nothing in the week is left alone. Turned off in My account's Notifications.
- Today (12.3, `/today`, `src/lib/today/service.ts`, first in the nav, `batch.read`): the farm in view
  (or every farm) at a glance. "Needs you" first (the farm's day not logged, vaccines due, stock running low,
  invoices overdue), then one tile a part, each opening its own screen: birds alive and died today,
  whether the farm's day is in (with several farms, how many are), feed's days left (the Inventory screen's own figure for one farm) and used today,
  eggs today (layers only), sold in the last 7 days (`orderSums`, linking to Sales on those days) and
  owed to you (`invoiceAnalytics`). Each part follows the role's permissions. Its guide is
  `today-at-a-glance` (migration `2027-01-02-today-guide`). It's timed in the load test. Owners and
  managers start on it: `homeFor` is `/today` for them, sign-in goes to the `home` it answers when no
  page was asked for, and the installed app opens `/start` (`manifest.ts`), which the proxy sends to
  each person's home.
