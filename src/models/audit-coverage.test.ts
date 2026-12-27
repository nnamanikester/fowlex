import { describe, expect, it } from "vitest";

import { ALL_MODELS } from "./index";
import { isAudited } from "./plugins/audit";

/**
 * Every record people keep is in the audit log. The only ones left out, and why: the log itself
 * (append-only), the number counters (bookkeeping), Paystack's raw webhook events (Paystack's own
 * messages, logged through what they change), password-reset links (secrets) and the record of
 * data migrations run (the platform's own bookkeeping; what they change is counted in it), and sign-in
 * accounts (no business owns one: what happens to it is logged as events in each of its businesses,
 * and its name is copied onto each membership, which is audited), and Fowlex's own staff (no
 * business owns them: what they do is in the admin audit log, itself append-only), and the plans
 * businesses choose from and Fowlex's billing settings (Fowlex's own; every change to either is in
 * the admin audit log too), and Fowlex's own invoice numbers (bookkeeping, like the counters), and the record of a business's
 * data deletion (Fowlex's own; every change to it is in the admin audit log), and wallets and their
 * ledger (every change to a wallet is a line in the ledger, which is itself append-only).
 */
const NOT_AUDITED = [
  "AuditLog",
  "Counter",
  "PlatformCounter",
  "DataDeletion",
  "WebhookEvent",
  "PasswordReset",
  "MigrationRun",
  "Account",
  "PlatformUser",
  "AdminAudit",
  "Plan",
  "PlatformSettings",
  "Wallet",
  "WalletTransaction",
  // Fowlex's own Paystack state: changed only in the console, where each change is in the admin audit log.
  "Treasury",
  // Paystack's own ledger rows, as reconciling read them: Paystack's record, not people's.
  "PaystackLedgerRow",
  // Fowlex's own withdrawals: each one is in the admin audit log with its reason.
  "PlatformWithdrawal",
  // Secrets: a withdrawal PIN's hash (set and reset are logged as events) and two-step codes.
  "WithdrawalPin",
  "VerificationCode",
  // A secret too: the code and link that confirm an email (confirming is logged as an event).
  "EmailConfirmation",
  // The record of agreeing to the terms: itself the evidence, written once and never changed.
  "TermsAcceptance",
  // A sign-up's answers while it's set up: what setup makes with them is audited where it's made.
  "Onboarding",
  // The help centre's guides: Fowlex's own, every change to one is in the admin audit log.
  "HelpArticle",
  // A person's "Was this helpful?" answer: a vote, not a record of the business (counted on the guide).
  "HelpVote",
  // A person's private message to Fowlex: not the business's books; what staff do with it is in the admin audit log.
  "SupportRequest",
  // Fowlex's own daily figures for its dashboard: worked out from records that are audited, never edited by anyone.
  "MetricSnapshot",
  // Staff's private notes on a business: Fowlex's, not the business's; each is in the admin audit log.
  "BusinessNote",
  // Staff looking as a business: each visit is in the admin audit log and the business's activity log as events.
  "SupportVisit",
  // Fowlex's own bookkeeping: scheduled job runs and the email delivery log.
  "JobRun",
  // A business's background export: bookkeeping of a download (the export is logged as an event).
  "ExportJob",
  "JobCursor",
  "EmailLog",
  // Fowlex's messages to businesses (every change in the admin audit log) and who put each away (before receipts).
  "Announcement",
  "AnnouncementDismissal",
  // What each person did with a message (saw, put away, clicked) and emails opened: counts, not records anyone keeps.
  "AnnouncementReceipt",
  "AnnouncementEmailOpen",
  // The record of each request about a business's data: Fowlex's own, in the admin audit log too.
  "DataRequest",
  // Counts of tries for rate limits: hashed, short-lived bookkeeping.
  "RateLimit",
  // Request ids of changes sent from phones that went through (src/lib/offline/once.ts): short-lived bookkeeping.
  "AppliedChange",
  // Counts of feature use per business and day (src/lib/usage): Fowlex's insight, nothing anyone recorded.
  "FeatureUse",
  // The days each person opened Fowlex in a business (src/lib/usage/opened.ts): Fowlex's insight, nothing anyone recorded.
  "ActivityDay",
  // Sign-in secrets and their bookkeeping: passkeys' public keys, one-time challenges and signed-in
  // devices. Adding, removing and resetting them is logged as events (and in the admin audit log).
  "Passkey",
  "WebAuthnChallenge",
  "DeviceSession",
  // A phone's push subscription (Phase 12): the browser's own keys, kept only to send to it.
  "PushDevice",
  // Which daily log reminders went out: short-lived bookkeeping so each is sent once.
  "ReminderSent",
];

const audited = isAudited;

describe("audit coverage", () => {
  it("logs every model's changes, except the few that mustn't be", () => {
    const missing = ALL_MODELS.filter((m) => !NOT_AUDITED.includes(m.modelName) && !audited(m.schema));
    expect(missing.map((m) => m.modelName)).toEqual([]);
    // And the exceptions really are exceptions: a model moved into the log is taken off this list.
    const listed = ALL_MODELS.filter((m) => NOT_AUDITED.includes(m.modelName));
    expect(listed.filter((m) => audited(m.schema)).map((m) => m.modelName)).toEqual([]);
    expect(listed.map((m) => m.modelName).sort()).toEqual([...NOT_AUDITED].sort());
  });
});
