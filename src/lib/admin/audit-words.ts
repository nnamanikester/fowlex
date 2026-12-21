import { actionLabel } from "./labels";

/**
 * The admin audit log in words (client-safe): a row as a sentence, the device it came from, and
 * where its records live in the console.
 */

export type AuditTarget = {
  businessId: string | null;
  businessName: string | null;
  type: string | null;
  id: string | null;
};

/** A label as the rest of a sentence: "Refunded a payment" → "refunded a payment". */
const rest = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

/** Events whose label doesn't follow a name. */
const OWN_WORDS: Record<string, (who: string) => string> = {
  passkey_refused: (who) => `${who}'s passkey was refused (it may have been copied)`,
};

/**
 * Actions whose kind says more than the permission they're done under (Settings is `plans.edit`):
 * `action:kind` → the rest of the sentence.
 */
const KIND_WORDS: Record<string, string> = {
  "plans.edit:company_tax": "changed the company and tax settings",
  "plans.edit:billing_rules": "changed the billing settings",
  "plans.edit:billing_settings": "changed the billing settings",
  "plans.edit:fee_schedule": "changed the fees",
  "plans.edit:price": "changed a plan's price",
  "support.reply:contacts": "changed the support contacts",
  "support.reply:sla": "changed the reply targets",
  "support.reply:macro_create": "made a saved reply",
  "messages.send:publish": "published a message",
  "messages.send:draft": "saved a message as a draft",
  "messages.send:edit": "changed a message",
  "messages.send:end": "took down a message",
  "messages.send:duplicate": "duplicated a message",
  "messages.send:delete": "deleted a message draft",
  "operations.run:maintenance_on": "turned the maintenance banner on",
  "operations.run:maintenance_off": "turned the maintenance banner off",
  "withdrawals.freeze:withdrawal_rules": "changed the withdrawal limits",
};

/** A record type in words: `support_request` → "support request". */
export const typeWords = (type: string) => type.replace(/_/g, " ");

/**
 * One row as a sentence: "Sade Admin refunded a payment (partial) for Harbour Birds". Someone the
 * log doesn't know (a sign-in with an unknown email) is named by the email they typed.
 */
export function auditSentence(row: {
  admin: { name: string; email: string };
  action: string;
  kind: string | null;
  target: AuditTarget;
}) {
  const who = row.admin.name || row.admin.email || "Someone";
  const own = row.kind ? KIND_WORDS[`${row.action}:${row.kind}`] : undefined;
  const said = own ? `${who} ${own}` : (OWN_WORDS[row.action]?.(who) ?? `${who} ${rest(actionLabel(row.action))}`);
  const kind = row.kind && !own ? ` (${row.kind.replace(/_/g, " ")})` : "";
  const business = row.target.businessId ? ` for ${row.target.businessName ?? "a business no longer here"}` : "";
  return `${said}${kind}${business}`;
}

/** The browser and system a user agent names, in words: "Chrome on macOS"; null when it can't tell. */
export function deviceOf(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const system = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X|Macintosh/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? null;
}

/** Where a record of each type opens in the console, when it has a page of its own. */
const RECORD_PAGES: Record<string, (id: string) => string> = {
  business: (id) => `/businesses/${id}`,
  staff: (id) => `/staff/${id}`,
  announcement: (id) => `/messages/${id}`,
  help_article: (id) => `/help/${id}`,
  support_request: (id) => `/support/${id}`,
  platform_settings: () => "/settings",
  fee_schedule: () => "/settings?section=fees",
};
export const recordPage = (type: string | null, id: string | null) =>
  type && id && RECORD_PAGES[type] ? RECORD_PAGES[type](id) : null;

/**
 * Which lines differ between two texts (the values before and after, pretty-printed): the lines
 * of each outside their longest common run, as a line diff shows them. A trailing comma doesn't
 * count, so a field added at the end doesn't mark the one before it.
 */
export function lineDiff(before: string[], after: string[]): { removed: Set<number>; added: Set<number> } {
  const a = before.map((l) => l.replace(/,$/, ""));
  const b = after.map((l) => l.replace(/,$/, ""));
  // lcs[i][j]: the longest common run of a[i..] and b[j..].
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const removed = new Set<number>();
  const added = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) removed.add(i++);
    else added.add(j++);
  }
  while (i < a.length) removed.add(i++);
  while (j < b.length) added.add(j++);
  return { removed, added };
}
