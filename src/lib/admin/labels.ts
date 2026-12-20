import { ADMIN_ACTIONS, type AdminAction } from "./permissions";

/** Sign-ins and sign-outs, logged with the changes. */
export const ADMIN_EVENTS = [
  "sign_in",
  "sign_in_failed",
  "sign_in_locked",
  "sign_out",
  "authenticator_enrolled",
  "passkey_added",
  "passkey_removed",
  "passkey_refused",
  "password_changed",
  "recovery_codes_made",
  "authenticator_removed",
  "signed_out_everywhere",
] as const;
export type AdminEvent = (typeof ADMIN_EVENTS)[number];

/** Every action the admin audit log can hold: the permissions, then the sign-in events. */
export const LOGGED_ACTIONS = [...ADMIN_ACTIONS, ...ADMIN_EVENTS] as const;
export type LoggedAction = (typeof LOGGED_ACTIONS)[number];

/** Each, in plain words, for the log. */
export const ACTION_LABELS: Record<LoggedAction, string> = {
  "plans.edit": "Changed a plan",
  "features.override": "Switched a feature for a business",
  "subscription.change": "Changed a subscription",
  "deal.create": "Made a deal",
  "wallet.correct": "Corrected a wallet",
  "wallet.fund": "Funded a wallet",
  "withdrawal.review": "Reviewed a withdrawal",
  "withdrawals.freeze": "Froze withdrawals",
  "treasury.withdraw": "Withdrew Fowlex's money",
  "refund.issue": "Refunded a payment",
  "payments.check": "Checked payments with Paystack",
  "business.suspend": "Suspended a business",
  impersonate: "Looked as a business",
  "impersonate.write": "Looked as a business, able to change things",
  "data.delete": "Deleted data",
  "staff.manage": "Changed the staff",
  "help.edit": "Edited the help centre",
  "support.reply": "Answered a support message",
  "notes.write": "Wrote a private note on a business",
  "operations.run": "Ran a job, replayed a webhook, or changed the maintenance banner or a rollout",
  "messages.send": "Wrote or took down a message to businesses",
  "data.export": "Exported a business's data for it",
  "businesses.read": "Read businesses",
  "payments.read": "Read payments",
  "audit.read": "Read the audit log",
  "operations.read": "Read operations",
  sign_in: "Signed in",
  sign_in_failed: "Failed to sign in",
  sign_in_locked: "Locked out of signing in",
  sign_out: "Signed out",
  authenticator_enrolled: "Set up an authenticator",
  passkey_added: "Added a passkey",
  passkey_removed: "Removed a passkey",
  passkey_refused: "Passkey refused (it may have been copied)",
  password_changed: "Changed their password",
  recovery_codes_made: "Made new recovery codes",
  authenticator_removed: "Removed their authenticator",
  signed_out_everywhere: "Signed out every other device",
};

export const actionLabel = (action: string) => ACTION_LABELS[action as LoggedAction] ?? action;

/** The permissions only, for code that needs to tell a change from a sign-in event. */
export const isPermission = (action: string): action is AdminAction =>
  (ADMIN_ACTIONS as readonly string[]).includes(action);
