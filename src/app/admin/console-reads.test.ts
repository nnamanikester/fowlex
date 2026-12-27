import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The console's screens read through React Query (17.12, src/lib/queries/admin): each section by
 * its own request, with its own skeleton and note, and a change refreshing only what it touched. A
 * screen that still fetches in a useEffect is listed below until it moves; the list only shrinks.
 */
const WAITING = [
  "src/app/admin/(console)/audit/_components/audit-log.tsx",
  "src/app/admin/(console)/businesses/_components/business-list.tsx",
  "src/app/admin/(console)/deals/_components/agree-deal.tsx",
  "src/app/admin/(console)/deals/_components/deal-panel.tsx",
  "src/app/admin/(console)/deals/_components/deals-desk.tsx",
  "src/app/admin/(console)/help/_components/help-editor.tsx",
  "src/app/admin/(console)/messages/_components/message-editor/message-editor.tsx",
  "src/app/admin/(console)/messages/_components/message-editor/use-reach.ts",
  "src/app/admin/(console)/messages/_components/messages-desk.tsx",
  "src/app/admin/(console)/operations/_components/operations-panels/rollout-panel.tsx",
  "src/app/admin/(console)/operations/_components/operations-panels/use-operations.ts",
  "src/app/admin/(console)/plans/_components/plan-editor/plan-editor.tsx",
  "src/app/admin/(console)/plans/_components/plan-record.tsx",
  "src/app/admin/(console)/plans/_components/plans-catalog.tsx",
  "src/app/admin/(console)/settings/_components/fee-settings.tsx",
  "src/app/admin/(console)/settings/_components/settings-desk/settings-desk.tsx",
  "src/app/admin/(console)/settings/_components/support-settings.tsx",
  "src/app/admin/(console)/staff/_components/staff-detail.tsx",
  "src/app/admin/(console)/subscriptions/_components/renewals-forecast.tsx",
  "src/app/admin/(console)/subscriptions/_components/subscription-panel.tsx",
  "src/app/admin/(console)/subscriptions/_components/subscriptions-desk/subscriptions-desk.tsx",
  "src/app/admin/(console)/support/_components/support-desk.tsx",
  "src/app/admin/(console)/support/_components/ticket-view/ticket-view.tsx",
  "src/app/admin/(console)/treasury/_components/fund-business-sheet.tsx",
  "src/app/admin/(console)/treasury/_components/ledger-explorer.tsx",
  "src/app/admin/(console)/withdrawals/_components/withdrawal-panel.tsx",
  "src/app/admin/(console)/withdrawals/_components/withdrawals-desk.tsx",
  "src/app/admin/_components/use-business-search.ts",
];

const root = join(__dirname, "..", "..", "..");
const admin = __dirname;
const signIn = join(admin, "sign-in");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    // Signing in is one step a screen, each answering the last: nothing there loads to show.
    if (path === signIn) return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/**
 * Whether the screen reads the server from an effect: an effect that fetches, or an effect beside a
 * GET through authRequest (the effect calling a load function that makes it).
 */
function fetchesInEffect(text: string) {
  if (!/useEffect\(/.test(text)) return false;
  if (/\b(authRequest|apiRequest)\b[\s\S]{0,300}?"GET"/.test(text)) return true;
  return text
    .split(/useEffect\(/)
    .slice(1)
    .some((after) => /\b(authRequest|apiRequest|fetch)\b/.test(after.split(/,\s*\[[^\]]*\]\s*\)/)[0]));
}

const files = sources(admin).map((path) => relative(root, path).split("\\").join("/"));

describe("the console reads through React Query", () => {
  it.each(files.filter((path) => !WAITING.includes(path)))("%s never fetches in a useEffect", (path) => {
    expect(fetchesInEffect(readFileSync(join(root, path), "utf8"))).toBe(false);
  });

  it("lists only screens that still do", () => {
    for (const path of WAITING) {
      expect(files, `${path} is gone: take it off the list`).toContain(path);
      expect(fetchesInEffect(readFileSync(join(root, path), "utf8")), `${path} moved: take it off the list`).toBe(true);
    }
  });

  it("knows a fetch in an effect from one in a handler", () => {
    expect(fetchesInEffect(`React.useEffect(() => { authRequest("/api/x", "GET").then(set); }, []);`)).toBe(true);
    expect(
      fetchesInEffect(`React.useEffect(() => { input.focus(); }, []); const save = () => authRequest("/x", "POST");`),
    ).toBe(false);
  });
});
