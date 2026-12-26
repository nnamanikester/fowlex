# Rate limits

How Fowlex counts tries and refuses too many.

Counts live in MongoDB (`RateLimit`, a TTL collection, one `$inc` per try; no Redis), kept by
`src/lib/rate-limit`: each rule in `RULES` (limit, window, message) counts by address (`ipOf`) or
account, stored only as a hash. Over the limit is a calm 429 `rate_limited` with `Retry-After`.

- `limit(rule, who)` counts and refuses; signing in counts only wrong tries (`ensureUnder` before,
  `count1` after a wrong password or code), on top of the account's own lock (5 in a row, 15 minutes).
- In `apiRoute`/`adminRoute` a `RateLimited` throw becomes the 429; routes outside them use
  `refusal429`. Public pages (pay link, order page) use `pageWait` and show `BusyPage`.
- A new public door (no session, or one that sends email or starts a payment) gets a rule.
