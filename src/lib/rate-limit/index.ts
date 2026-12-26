import "server-only";

import { createHash } from "node:crypto";

import { waitWords } from "./words";
import { errorResponse, HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { RateLimitModel } from "@/models/rate-limit";

/**
 * Rate limits, kept in MongoDB (no Redis): each rule counts tries by one address or one account in
 * fixed windows, one document per window, moved on by a single atomic `$inc` (so two requests at
 * once both count). Past the limit, the answer is a calm 429 with `Retry-After`, the seconds until
 * the window ends. Who is counted is stored only as a hash.
 */
export type Rule = {
  /** The rule's name, part of every count's key. */
  name: string;
  /** How many tries a window allows; the next one is refused. */
  limit: number;
  /** The window's length, in seconds. */
  window: number;
  /** What the refusal says, before "Try again in …". */
  message: string;
};

const TEN_MINUTES = 600;
const HOUR = 3600;

const rule = (name: string, limit: number, window: number, message: string): Rule => ({
  name,
  limit,
  window,
  message,
});

const BUSY = "That's a lot of tries from here.";

/**
 * Every limit Fowlex keeps, by what it guards. Addresses get room for a farm's whole team behind
 * one mobile network's address; accounts are held tighter. Signing in counts only wrong passwords
 * and codes (an account's own lock, src/lib/auth/service.ts, pauses it after five in a row).
 */
export const RULES = {
  /** Wrong passwords (or codes) from one address. */
  signInIp: rule("sign-in:ip", 10, TEN_MINUTES, "That's a lot of wrong tries from here."),
  /** Passkey sign-ins started (each makes a challenge), from one address. */
  passkeyIp: rule("passkey:ip", 60, TEN_MINUTES, BUSY),
  /** "Export everything", by one business. */
  exportBusiness: rule("export:business", 3, HOUR, "That's a few exports in an hour."),
  /** Forgot-password emails asked for, from one address and for one email. */
  forgotIp: rule("forgot:ip", 10, HOUR, BUSY),
  forgotAccount: rule("forgot:account", 3, HOUR, "We've sent a few reset links to this email already."),
  /** New passwords set from reset links, from one address. */
  resetIp: rule("reset:ip", 20, TEN_MINUTES, BUSY),
  /** New sign-ups from one address. */
  signupIp: rule("signup:ip", 10, HOUR, "That's a lot of sign-ups from here."),
  /** "Is this email free?" while signing up, from one address. */
  emailCheckIp: rule("email-check:ip", 60, TEN_MINUTES, BUSY),
  /** Email codes sent (and resent, and to a changed email), from one address. */
  emailCodeIp: rule("email-code:ip", 20, HOUR, "That's a lot of codes sent from here."),
  /** Moving an account to a new email: codes sent, by one person. */
  emailChangeAccount: rule("email-change:account", 5, HOUR, "That's a lot of codes sent."),
  /** Email codes typed in, from one address and for one account. */
  emailConfirmIp: rule("email-confirm:ip", 30, TEN_MINUTES, BUSY),
  emailConfirmAccount: rule("email-confirm:account", 10, TEN_MINUTES, "That's a lot of codes tried."),
  /** Invites accepted (or tried), from one address. */
  inviteAcceptIp: rule("invite-accept:ip", 20, TEN_MINUTES, BUSY),
  /** Invites sent, by one person. */
  inviteSendAccount: rule("invite-send:account", 30, HOUR, "That's a lot of invites in an hour."),
  /** A pay link's page and its money steps, from one address. */
  payPageIp: rule("pay-page:ip", 120, TEN_MINUTES, BUSY),
  payStartIp: rule("pay-start:ip", 20, TEN_MINUTES, "That's a lot of payments started from here."),
  /** "Has the transfer landed?", asked every few seconds while someone waits. */
  payCheckIp: rule("pay-check:ip", 300, TEN_MINUTES, BUSY),
  /** The order page and its orders, from one address. */
  shopPageIp: rule("shop-page:ip", 120, TEN_MINUTES, BUSY),
  shopOrderIp: rule("shop-order:ip", 5, TEN_MINUTES, "That's a lot of orders at once. Wait a few minutes, or call us."),
  /** Pay now in the customer portal, by one customer. */
  portalPayAccount: rule("portal-pay:account", 20, TEN_MINUTES, "That's a lot of payments started."),
  /** Messages to Fowlex's support, from one address. */
  helpContactIp: rule("help-contact:ip", 20, HOUR, "You've sent us a lot of messages."),
  /** fowlex.com's contact form (a walkthrough, a question), from one address. */
  siteEnquiryIp: rule("site-enquiry:ip", 5, HOUR, "You've sent us a few messages already. We'll be in touch."),
  /** Test notifications sent to one's own phones (My account). */
  notifyTestAccount: rule("notify-test:account", 5, HOUR, "That's a few test notifications in an hour."),
  /** The console: wrong passwords and codes from one address. */
  consoleSignInIp: rule("console-sign-in:ip", 10, TEN_MINUTES, "That's a lot of wrong tries from here."),
} as const satisfies Record<string, Rule>;

/** A refusal for going over a limit: a 429, and how long to wait. */
export class RateLimited extends HttpError {
  constructor(
    message: string,
    readonly retryAfter: number,
  ) {
    super(429, "rate_limited", message, undefined, { retryAfter });
    this.headers = { "Retry-After": String(retryAfter) };
  }
}

export { waitWords };

/** The address a request came from: Vercel's own header first, then the first forwarded one. */
export function ipOf(request: { headers: Headers } | Headers): string {
  const headers = request instanceof Headers ? request : request.headers;
  return headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

const keyOf = (rule: Rule, who: string, window: number) =>
  `${rule.name}:${createHash("sha256").update(`${rule.name}:${who.trim().toLowerCase()}`).digest("base64url").slice(0, 32)}:${window}`;

function windowOf(rule: Rule, now: Date) {
  const index = Math.floor(now.getTime() / 1000 / rule.window);
  const endsAt = (index + 1) * rule.window * 1000;
  return { index, endsAt, retryAfter: Math.max(1, Math.ceil((endsAt - now.getTime()) / 1000)) };
}

function refusal(rule: Rule, retryAfter: number) {
  return new RateLimited(`${rule.message} ${waitWords(retryAfter)}`, retryAfter);
}

/** How many tries `who` has made under `rule` in this window. */
export async function triesOf(rule: Rule, who: string, now = new Date()) {
  await connectDb();
  const { index } = windowOf(rule, now);
  const found = await RateLimitModel.findById(keyOf(rule, who, index), { count: 1 }).lean();
  return found?.count ?? 0;
}

/**
 * Counts one try by `who` (an address, an email) under `rule`, and refuses it (throws RateLimited)
 * when it's past the limit. For things where every try counts: emails sent, orders, sign-ups.
 */
export async function limit(rule: Rule, who: string, now = new Date()) {
  const count = await count1(rule, who, now);
  if (count > rule.limit) throw refusal(rule, windowOf(rule, now).retryAfter);
  return count;
}

/** Counts one try without refusing it: a wrong password, after it was checked. */
export async function count1(rule: Rule, who: string, now = new Date()) {
  await connectDb();
  const { index, endsAt } = windowOf(rule, now);
  const counted = await RateLimitModel.findOneAndUpdate(
    { _id: keyOf(rule, who, index) },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(endsAt) } },
    { upsert: true, returnDocument: "after", projection: { count: 1 } },
  ).lean();
  return counted!.count;
}

/**
 * Refuses (throws RateLimited) when `who` already used every try `rule` allows in this window,
 * without counting this one: for sign-in, where only wrong tries are counted (with count1, after).
 */
export async function ensureUnder(rule: Rule, who: string, now = new Date()) {
  if ((await triesOf(rule, who, now)) >= rule.limit) throw refusal(rule, windowOf(rule, now).retryAfter);
}

/**
 * For a route outside apiRoute: the 429 to answer (with `Retry-After`) when `who` is over `rule`,
 * else null to go on. Counts this try, unless `count: false` (only wrong tries count, after).
 */
export async function refusal429(rule: Rule, who: string, { count = true, now = new Date() } = {}) {
  try {
    if (count) await limit(rule, who, now);
    else await ensureUnder(rule, who, now);
    return null;
  } catch (error) {
    if (error instanceof RateLimited) return errorResponse(error);
    throw error;
  }
}
