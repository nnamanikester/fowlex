/** What a member of Fowlex's own staff does in the admin console. Kept free of server imports: the shell reads it too. */
export const ADMIN_ROLES = ["super_admin", "treasury", "support", "billing", "sales", "read_only"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/**
 * Everything someone on Fowlex's staff may do in the console. Changes first (each one checked by
 * the route that does it, and audited), then what may be read.
 */
export const ADMIN_CHANGES = [
  "plans.edit",
  "features.override",
  "subscription.change",
  "deal.create",
  "wallet.correct",
  "wallet.fund",
  "withdrawal.review",
  "withdrawals.freeze",
  "treasury.withdraw",
  "refund.issue",
  "payments.check",
  "business.suspend",
  "impersonate",
  "impersonate.write",
  "data.delete",
  "staff.manage",
  "help.edit",
  "support.reply",
  "notes.write",
  "operations.run",
  "messages.send",
  "data.export",
] as const;
export const ADMIN_READS = ["businesses.read", "payments.read", "audit.read", "operations.read"] as const;
export const ADMIN_ACTIONS = [...ADMIN_CHANGES, ...ADMIN_READS] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

/**
 * The one table of who does what. A super admin does everything; each other role does its own
 * job and reads what that job needs:
 * - treasury: the money (wallets, withdrawals, freezes, Fowlex's own withdrawal);
 * - billing: subscriptions, deals and refunds;
 * - support: helps businesses (looks as one, read-only, answers their messages and keeps the help centre);
 * - sales: trials and deals for the businesses it brings in;
 * - read_only: sees everything there is to read, changes nothing.
 */
const TABLE: Record<AdminRole, readonly AdminAction[]> = {
  super_admin: ADMIN_ACTIONS,
  treasury: [
    "wallet.correct",
    "wallet.fund",
    "withdrawal.review",
    "withdrawals.freeze",
    "treasury.withdraw",
    "payments.check",
    "notes.write",
    "businesses.read",
    "payments.read",
  ],
  billing: [
    "subscription.change",
    "deal.create",
    "refund.issue",
    "payments.check",
    "notes.write",
    "businesses.read",
    "payments.read",
  ],
  support: ["impersonate", "help.edit", "support.reply", "messages.send", "notes.write", "businesses.read"],
  sales: ["deal.create", "notes.write", "businesses.read"],
  read_only: ADMIN_READS,
};

/** Whether a staff role may do `action`. Anything not in the table is refused. */
export function canAdmin(role: AdminRole | string, action: AdminAction | string): boolean {
  return (TABLE[role as AdminRole] as readonly string[] | undefined)?.includes(action) ?? false;
}

/** Everything a role may do, in the table's order. */
export const adminActionsOf = (role: AdminRole): AdminAction[] => [...(TABLE[role] ?? [])];

/** What each role is called on screen, and what it's for. */
export const ADMIN_ROLE_LABELS: Record<AdminRole, { label: string; about: string }> = {
  super_admin: { label: "Super admin", about: "Everything, including staff and plans." },
  treasury: { label: "Treasury", about: "Wallets, withdrawals and Fowlex's own money." },
  billing: { label: "Billing", about: "Subscriptions, deals and refunds." },
  support: { label: "Support", about: "Helps businesses and keeps the help centre." },
  sales: { label: "Sales", about: "Trials and deals for new businesses." },
  read_only: { label: "Read only", about: "Sees everything, changes nothing." },
};

/** What each permission lets someone do, in their words: the Roles tab and a person's page. */
export const PERMISSION_LABELS: Record<AdminAction, string> = {
  "plans.edit": "Edit plans, VAT and fees",
  "features.override": "Switch a feature or limit for a business",
  "subscription.change": "Change a subscription",
  "deal.create": "Make or end a deal",
  "wallet.correct": "Correct a wallet",
  "wallet.fund": "Fund a business's wallet from Fowlex's money",
  "withdrawal.review": "Review withdrawals",
  "withdrawals.freeze": "Freeze withdrawals",
  "treasury.withdraw": "Withdraw Fowlex's own money",
  "refund.issue": "Refund a payment",
  "payments.check": "Check waiting payments with Paystack",
  "business.suspend": "Suspend or restore a business",
  impersonate: "Look as a business, read-only",
  "impersonate.write": "Look as a business, able to change things",
  "data.delete": "Delete a business's data",
  "staff.manage": "Manage the staff",
  "help.edit": "Edit the help centre",
  "support.reply": "Answer support messages",
  "notes.write": "Write private notes on a business",
  "operations.run": "Run jobs, replay webhooks, the notice and rollouts",
  "messages.send": "Write messages to businesses",
  "data.export": "Export a business's data for it",
  "businesses.read": "See businesses",
  "payments.read": "See money and payments",
  "audit.read": "See the audit log",
  "operations.read": "See operations",
};

/**
 * Why a role can't do `action`, for a locked button's tip: who can, so staff know whom to ask
 * ("Billing and Super admin can do this. You're Support."). Null when the role can.
 */
export function lockedReason(role: AdminRole, action: AdminAction): string | null {
  if (canAdmin(role, action)) return null;
  const who = ADMIN_ROLES.filter((r) => canAdmin(r, action)).map((r) => ADMIN_ROLE_LABELS[r].label);
  const list = who.length > 1 ? `${who.slice(0, -1).join(", ")} and ${who.at(-1)}` : who[0];
  return `${list} can do this. You're ${ADMIN_ROLE_LABELS[role].label}.`;
}
