# Operations: errors and uptime

Two things tell you Fowlex is in trouble before a farmer does: **Sentry** (errors, with ids only) and
an **uptime monitor** (is the site up). Both are free at Fowlex's size. Fowlex works without either;
they only start once you do the steps below.

## 1. Errors: Sentry

Fowlex sends errors from the business app, the console and people's browsers to Sentry, but only when
a DSN is set. Every report is scrubbed first (`src/lib/observability/scrub.ts`): it carries the
business id, the person's id, the page or API route and which app (`app` or `console`), and what went
wrong in the code. Never names, emails, phone numbers, amounts, request bodies, cookies or links'
secrets.

1. Sign up at [sentry.io](https://sentry.io) (the free Developer plan is enough to start).
2. Create a project: platform **Next.js**, name it `fowlex`. One project covers the app and the
   console (the console's errors are tagged `app: console`, so you can filter them).
3. In the project, open **Settings → Client Keys (DSN)** and copy the DSN.
4. In Vercel, **Project → Settings → Environment Variables**, add for **Production** (and Preview, if
   you want preview errors too):
   - `SENTRY_DSN` = the DSN (server errors, app and console)
   - `NEXT_PUBLIC_SENTRY_DSN` = the same DSN (errors in people's browsers)
5. Redeploy (the browser's DSN is fixed at build time).
6. In Sentry, **Settings → Security & Privacy**: turn on **Data Scrubber** and **Use Default
   Scrubbers** and **Prevent Storing of IP Addresses** (Fowlex already strips these; this is a
   second net).
7. **Alerts → Create Alert → Issues**: "A new issue is created" → email you (and anyone on call).

Optional:

- **Readable stack traces.** Create an auth token (**Settings → Auth Tokens**, scope
  `project:releases` and `org:read`) and add `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` (your organisation's
  slug) and `SENTRY_PROJECT` (`fowlex`) in Vercel. Builds then upload source maps to Sentry and
  delete them from the deployment. Without the token, builds never touch Sentry.
- **Performance traces.** `SENTRY_TRACES_SAMPLE_RATE` (server) and
  `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` (browser), a number from 0 to 1 (for example `0.05`). Off by
  default; the free plan's quota goes fast.

To check it works: after deploying, open Sentry's project, **Issues**, and wait for the next error,
or ask a developer to trigger one in a preview.

## 2. Uptime: a monitor and a status page

`/api/healthz` answers `{"ok":true}` (200) when Fowlex is up and its database answers within three
seconds, and `{"ok":false}` (503) when not. It needs no sign-in and shows nothing else. The console has
its own at `https://admin.fowlex.com/api/healthz`.

Use **one** of these (both free):

### Better Stack (Uptime)

1. Sign up at [betterstack.com](https://betterstack.com/uptime).
2. **Monitors → Create monitor**:
   - URL: `https://app.fowlex.com/api/healthz`
   - Alert us when: **URL becomes unavailable** (any status but 2xx counts as down)
   - Check frequency: 3 minutes (the free plan's)
   - Request timeout: 15 seconds; confirmation period: 1 minute (so one slow answer doesn't page you)
3. Create a second monitor for `https://admin.fowlex.com/api/healthz`.
4. **On-call / Escalation**: add your email and phone (SMS and calls are on the free plan for one
   person), and anyone else who should know.
5. **Status pages → Create status page**: name it "Fowlex status", add the app monitor (call it
   "Fowlex app"; leave the console off a public page), and use a subdomain such as
   `status.fowlex.com` (add the CNAME record it shows at your DNS provider).

### UptimeRobot

1. Sign up at [uptimerobot.com](https://uptimerobot.com).
2. **Add New Monitor**: type **HTTP(s)**, friendly name "Fowlex app", URL
   `https://app.fowlex.com/api/healthz`, interval 5 minutes (the free plan's).
3. Add a second for `https://admin.fowlex.com/api/healthz` ("Fowlex console").
4. **My Settings → Alert Contacts**: add your email (and the mobile app for push alerts), then tick
   them on both monitors.
5. **Status Pages → Add Status Page**: choose the app monitor, name it "Fowlex status", and point
   `status.fowlex.com` at it with the CNAME it shows.

### When it alerts

1. Open `https://app.fowlex.com/api/healthz` yourself. `{"ok":false}` means the database isn't
   answering: check MongoDB Atlas (**Clusters**, alerts, and whether the IP access list or the user
   changed). No answer at all: check Vercel's **Deployments** and [vercel-status.com](https://www.vercel-status.com).
2. Look in Sentry for errors in the same minutes.
3. If it will be more than a few minutes, post an incident on the status page in plain words.
