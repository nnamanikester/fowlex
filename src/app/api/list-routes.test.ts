import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every list API pages (7.12): a GET that answers a list that grows reads `?page=` and `?size=`
 * with `pageAsk` (src/lib/paging.ts) and answers a page with its total. Every other GET says here
 * why it isn't one. A new GET route fails this test until it's one or the other.
 */

const ONE = "One record.";
const FILE = "A file to download.";
const JOB = "A scheduled job, not read by people.";
const SUMMARY = "A summary: a few numbers or a fixed set of rows.";
const OWN = "The signed-in person's or business's own few.";
const CHOICES = "Choices for a form: a fixed, short set.";
const PUBLIC = "A public link's own page.";
const DEV = "Development and tests only.";
const HEALTH = "The health check uptime monitors call: ok or not.";

/** GETs that answer no list that grows, and why. */
const NOT_A_LIST: Record<string, string> = {
  account: OWN,
  "account/notifications": OWN,
  "account/photo": FILE,
  "account/security": OWN,
  "activity/unread": SUMMARY,
  "admin/announcements/[id]": ONE,
  "admin/audit/[id]": ONE,
  "admin/healthz": HEALTH,
  "admin/businesses/export": FILE,
  "admin/businesses/[id]/billing": ONE,
  "admin/businesses/[id]/features": ONE,
  "admin/businesses/[id]/people/[userId]/photo": FILE,
  "admin/businesses/[id]/profile": ONE,
  "admin/businesses/[id]/visit": ONE,
  "admin/deals/[id]": ONE,
  "admin/deals/terms": CHOICES,
  "admin/help/[id]": ONE,
  "admin/help/images/[id]": FILE,
  "admin/me": OWN,
  "admin/me/devices": OWN,
  "admin/me/passkeys": OWN,
  "admin/operations/rollouts/[key]": ONE,
  "admin/plans": "Fowlex's plans: a handful.",
  "admin/plans/[key]": ONE,
  "admin/search": "The search box's best matches, at most a few dozen.",
  "admin/session/expired": OWN,
  "admin/settings": SUMMARY,
  "admin/settings/fees": SUMMARY,
  "admin/settings/support": SUMMARY,
  "admin/settings/support/sla": SUMMARY,
  "admin/staff/[id]": ONE,
  "admin/subscriptions/[businessId]": ONE,
  "admin/subscriptions/desk/export": FILE,
  "admin/subscriptions/forecast": SUMMARY,
  "admin/support/[id]": ONE,
  "admin/support/[id]/screenshot": FILE,
  "admin/treasury":
    "Treasury's board: its numbers and Paystack's latest 50 rows; the full ledger pages (treasury/ledger).",
  "admin/withdrawals/[id]": ONE,
  announcements: "What shows in the app now: at most 20 live messages.",
  attendance: "One day's attendance: one row a person.",
  "auth/session/expired": OWN,
  "auth/signup": OWN,
  "auth/two-step": OWN,
  "auth/visit": OWN,
  banks: CHOICES,
  "banks/resolve": ONE,
  houses: "The farm's own few houses.",
  "batches/chicks": "What adding a batch starts from: the houses and hatcheries, as the Batches page loads them.",
  "flows/[kind]": "What a flow opened from anywhere starts from, as its own page loads it.",
  "offline/choices": CHOICES,
  billing: SUMMARY,
  "billing/invoices/[id]/pdf": FILE,
  "collections/[id]": ONE,
  "contracts/csv": FILE,
  "cron/billing": JOB,
  "cron/contracts": JOB,
  "cron/forecast": JOB,
  "cron/hatchery": JOB,
  "cron/log-reminders": JOB,
  "cron/low-stock": JOB,
  "cron/monthly": JOB,
  "cron/reconcile": JOB,
  "cron/recurring": JOB,
  "cron/reminders": JOB,
  "cron/treasury": JOB,
  "cron/wallets": JOB,
  "cron/weekly": JOB,
  "customers/[id]": ONE,
  "customers/[id]/statement": "One customer's statement over the days asked.",
  "customers/[id]/statement/pdf": FILE,
  "customers/csv": FILE,
  "dev/outbox": DEV,
  "dev/paystack/charge": DEV,
  "expense-categories": CHOICES,
  "expenses/attachable": CHOICES,
  "expenses/csv": FILE,
  "expenses/[id]": ONE,
  "expenses/[id]/pay": ONE,
  farms: OWN,
  "hatchery/settings/[id]/hatch-cost": ONE,
  health: SUMMARY,
  healthz: HEALTH,
  "help/contact": OWN,
  "help/guides/[slug]": ONE,
  "help/images/[id]": FILE,
  "help/screens": CHOICES,
  "help/support/unread": SUMMARY,
  "inventory/items": "A farm's stock items: its own catalogue, a few dozen.",
  "invoices/[id]": ONE,
  "invoices/[id]/pdf": FILE,
  "invoices/[id]/payments/csv": FILE,
  "invoices/csv": FILE,
  "invoices/aging": SUMMARY,
  "logs/csv": FILE,
  "logs/day": ONE,
  "money-check": SUMMARY,
  "payroll/[id]": ONE,
  "payroll/[id]/pay": ONE,
  "payroll/[id]/payslips": FILE,
  portal: OWN,
  "portal/collections/[id]": ONE,
  "portal/invoices/[id]": ONE,
  "portal/invoices/[id]/pdf": FILE,
  "portal/statement": FILE,
  "public/messages/images/[id]": FILE,
  "public/messages/opened/[id]/[token]": PUBLIC,
  "public/pay/[token]/collections/[id]": PUBLIC,
  "public/pay/[token]/pdf": FILE,
  "public/shop/[slug]": PUBLIC,
  "reports/[kind]": SUMMARY,
  "reports/summary": SUMMARY,
  "sales/csv": FILE,
  "sales/quote": ONE,
  "settings/export": FILE,
  "settings/export/[id]": FILE,
  "setup/checklist": SUMMARY,
  shop: OWN,
  "suppliers/csv": FILE,
  "uploads/[id]": FILE,
  "users/[id]/photo": FILE,
  "wallet/statement": FILE,
  "wallet/transactions/csv": FILE,
  "wallet/top-up/[id]": ONE,
  "wallet/withdrawals/preview": ONE,
};

/** Lists that page by a cursor instead (an endless feed read from the newest), and why. */
const BY_CURSOR: Record<string, string> = {
  activity: "The activity feed: newest first, `before` a cursor, as the bell scrolls.",
  "admin/treasury/ledger": "Every wallet line: newest first, `before` a cursor.",
};

/**
 * Lists still to page. Each is moved to paging in its own PR, and leaves this list when it does:
 * the test fails if one here already pages, so the list only shrinks.
 */
const NOT_YET: string[] = [];

const API = join(process.cwd(), "src/app/api");
function routes(dir = API): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routes(path);
    return name === "route.ts" ? [path] : [];
  });
}
const gets = routes()
  .map((file) => ({ route: file.slice(API.length + 1, -"/route.ts".length), source: readFileSync(file, "utf8") }))
  .filter((r) => /export (const|async function) GET\b/.test(r.source));
const pages = (source: string) => /\bpageAsk\(/.test(source);

describe("list APIs (7.12)", () => {
  it("page with page and size, or say why they don't", () => {
    const unknown = gets
      .filter((r) => !pages(r.source) && !NOT_A_LIST[r.route] && !BY_CURSOR[r.route] && !NOT_YET.includes(r.route))
      .map((r) => r.route);
    expect(unknown).toEqual([]);
  });

  it("list nothing as a list still to page that already pages, or as not a list that pages", () => {
    const paging = new Set(gets.filter((r) => pages(r.source)).map((r) => r.route));
    expect(NOT_YET.filter((r) => paging.has(r))).toEqual([]);
    expect(Object.keys(NOT_A_LIST).filter((r) => paging.has(r))).toEqual([]);
  });

  it("list no route that isn't there", () => {
    const there = new Set(gets.map((r) => r.route));
    expect([...Object.keys(NOT_A_LIST), ...Object.keys(BY_CURSOR), ...NOT_YET].filter((r) => !there.has(r))).toEqual(
      [],
    );
  });

  it("have every console list paging already", () => {
    const paged = gets.filter((r) => r.route.startsWith("admin/") && pages(r.source)).map((r) => r.route);
    expect(paged).toEqual(
      expect.arrayContaining([
        "admin/announcements",
        "admin/audit",
        "admin/businesses",
        "admin/deals",
        "admin/subscriptions/desk",
        "admin/businesses/[id]/timeline",
        "admin/data-requests",
        "admin/deals",
        "admin/help",
        "admin/operations",
        "admin/staff",
        "admin/support",
        "admin/support/macros",
        "admin/treasury/fees",
        "admin/treasury/own",
        "admin/withdrawals",
        "admin/withdrawals/desk",
      ]),
    );
  });
});
