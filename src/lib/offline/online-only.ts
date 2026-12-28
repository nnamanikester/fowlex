/*
 * What needs a signal (docs/offline.md, "What needs a signal"): everything else in the business app
 * is saved on the phone first and sent once (every API route runs a save once per request id,
 * `changedOnce`). These can't wait on a phone, and say so calmly instead of failing. A test walks
 * every route that changes something (src/app/api/offline-walk.test.ts): each is safe to send twice,
 * or listed here with its reason.
 */

/** Why something can't wait on a phone, in plain words. */
export const WHY = {
  money: "Real money moves through Paystack, so it happens with a signal.",
  identity: "It proves who you are, so it happens with a signal.",
  reach: "It reaches someone else at once, so it happens with a signal.",
  file: "A file goes up on its own, so it happens with a signal.",
  setup: "Setting up a business happens once, with a signal.",
} as const;
export type Why = keyof typeof WHY;

/** Whole places that stay online, by the start of their API path, and why. */
export const ONLINE_PLACES: Record<string, string> = {
  "admin/": "The console: Fowlex's staff work online.",
  "auth/": "Signing in proves who someone is.",
  "public/": "Customers' own pages (a pay link, the order page): they pay online.",
  "portal/": "The customer portal: customers pay online.",
  "cron/": "Scheduled jobs run on the server, not a phone.",
  "webhooks/": "Paystack and the email service telling Fowlex, not a phone.",
  "dev/": "Development and tests only.",
};

/** Routes in the business app that need a signal, as "METHOD path" (the path under /api), and why. */
export const ONLINE_ONLY: Record<string, Why> = {
  // Real money through Paystack.
  "POST wallet/top-up": "money",
  "POST wallet/withdrawals": "money",
  "POST wallet/withdrawals/[id]": "money",
  "POST wallet/pin": "money",
  "POST wallet/bank": "money",
  "POST wallet/code": "money",
  "PATCH wallet/security": "money",
  "POST expenses/[id]/pay": "money",
  "POST payroll/[id]/pay": "money",
  "POST payouts/[id]/otp": "money",
  "POST payouts/[id]/check": "money",
  "POST invoices/[id]/collect": "money",
  "POST invoices/[id]/pay-link": "money",
  "POST billing/checkout": "money",
  "POST billing/card": "money",
  "POST billing/verify": "money",
  "POST billing/change": "money",
  "DELETE billing/change": "money",
  "POST billing/cancel": "money",
  "DELETE billing/cancel": "money",
  "PATCH settings/payments": "money",
  // Proving who someone is.
  "POST account/password": "identity",
  "POST account/email": "identity",
  "POST account/email/confirm": "identity",
  "POST account/passkeys/options": "identity",
  "POST account/passkeys": "identity",
  "PATCH account/passkeys/[id]": "identity",
  "DELETE account/passkeys/[id]": "identity",
  "POST account/authenticator": "identity",
  "DELETE account/authenticator": "identity",
  "POST account/authenticator/confirm": "identity",
  "POST account/backup-codes": "identity",
  "POST account/two-step/later": "identity",
  "DELETE account/devices": "identity",
  "DELETE account/devices/[id]": "identity",
  "PATCH users/[id]": "identity",
  // Reaching someone else at once.
  "POST users/invites": "reach",
  "POST users/invites/[id]/resend": "reach",
  "DELETE users/invites/[id]": "reach",
  "POST customers/[id]/invite": "reach",
  "POST account/notifications/test": "reach",
  "POST account/notifications/devices": "reach",
  "DELETE account/notifications/devices": "reach",
  // Files that go up on their own (a save's own files go up with it, from the outbox).
  "POST uploads": "file",
  "POST help/support/screenshot": "file",
  // Setting up a business.
  "POST setup/[step]": "setup",
};

/** Whether a route (as "METHOD path", the path under /api with [params]) needs a signal. */
export function needsSignal(method: string, path: string): Why | null {
  return ONLINE_ONLY[`${method} ${path}`] ?? null;
}

/** The same for a URL a screen calls ("/api/expenses/66ab…/pay"): matched against the routes' [params]. */
export function urlNeedsSignal(method: string, url: string): Why | null {
  const path = url.replace(/^\/api\//, "").replace(/\?.*$/, "");
  for (const [key, why] of Object.entries(ONLINE_ONLY)) {
    const [m, route] = key.split(" ");
    if (m !== method) continue;
    const pattern = new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}$`);
    if (pattern.test(path)) return why;
  }
  return null;
}
