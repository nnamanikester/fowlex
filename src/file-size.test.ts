import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * One file, one job (16.5): no source file over 600 lines, and none exporting more than 25 things.
 * Tests don't count, and nor does an index's export count (it re-exports its folder, whose files
 * are each held to it). A file that can't keep to it yet is listed below with why: a catalog, a
 * generated file, or "waiting for its split". The list only shrinks: a file split, or under both
 * limits, fails the test until it's taken off.
 */
const MAX_LINES = 600;
const MAX_EXPORTS = 25;

const REASONS = ["a catalog", "generated", "waiting for its split"] as const;

const EXCEPTIONS: Record<string, (typeof REASONS)[number]> = {
  "src/app/(dashboard)/batches/[id]/_components/batch-detail.tsx": "waiting for its split",
  "src/app/(dashboard)/batches/[id]/_components/health-flow.tsx": "waiting for its split",
  "src/app/(dashboard)/batches/_components/batch-sheet.tsx": "waiting for its split",
  "src/app/(dashboard)/contracts/[id]/_components/contract-dashboard.tsx": "waiting for its split",
  "src/app/(dashboard)/expenses/_components/expense-sheet.tsx": "waiting for its split",
  "src/app/(dashboard)/expenses/_components/expenses-board.tsx": "waiting for its split",
  "src/app/(dashboard)/expenses/_components/spend-sheet.tsx": "waiting for its split",
  "src/app/(dashboard)/log/_components/log-form.tsx": "waiting for its split",
  "src/app/(dashboard)/log/_components/simple-log.tsx": "waiting for its split",
  "src/app/(dashboard)/sales/_components/order-sheet.tsx": "waiting for its split",
  "src/app/(dashboard)/sales/_components/sell-now-flow.tsx": "waiting for its split",
  "src/app/(dashboard)/settings/_components/business-settings.tsx": "waiting for its split",
  "src/app/(dashboard)/settings/billing/_components/plans.tsx": "waiting for its split",
  "src/app/admin/(console)/businesses/_components/business-page.tsx": "waiting for its split",
  "src/app/admin/(console)/messages/_components/message-editor.tsx": "waiting for its split",
  "src/app/admin/(console)/operations/_components/operations-panels.tsx": "waiting for its split",
  "src/app/admin/(console)/plans/_components/plan-editor.tsx": "waiting for its split",
  "src/app/admin/(console)/settings/_components/settings-desk.tsx": "waiting for its split",
  "src/app/admin/(console)/subscriptions/_components/subscriptions-desk.tsx": "waiting for its split",
  "src/app/admin/(console)/support/_components/ticket-view.tsx": "waiting for its split",
  "src/app/admin/(console)/treasury/_components/treasury-board.tsx": "waiting for its split",
  "src/app/admin/_components/admin-shell.tsx": "waiting for its split",
  "src/app/auth/signup/_components/signup-flow.tsx": "waiting for its split",
  "src/app/order/[slug]/_components/order-page.tsx": "waiting for its split",
  "src/app/setup/_components/setup-flow.tsx": "waiting for its split",
  "src/components/tables/data-table.tsx": "waiting for its split",
  "src/components/wallet/withdraw-section.tsx": "waiting for its split",
  "src/lib/admin/metrics.ts": "waiting for its split",
  "src/lib/auth/jwt.ts": "waiting for its split",
  "src/lib/batches/rules.ts": "waiting for its split",
  "src/lib/batches/service.ts": "waiting for its split",
  "src/lib/contracts/service.ts": "waiting for its split",
  "src/lib/expenses/service.ts": "waiting for its split",
  "src/lib/hatchery/rules.ts": "waiting for its split",
  "src/lib/hatchery/settings.ts": "waiting for its split",
  "src/lib/invoices/service.ts": "waiting for its split",
  "src/lib/logs/rules.ts": "waiting for its split",
  "src/lib/logs/service.ts": "waiting for its split",
  "src/lib/messages/service.ts": "waiting for its split",
  "src/lib/onboarding/rules.ts": "waiting for its split",
  "src/lib/sales/service.ts": "waiting for its split",
  "src/lib/wallets/security.ts": "waiting for its split",
  "src/lib/wallets/withdrawals.ts": "waiting for its split",
};

const root = join(__dirname, "..");
const src = __dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

/** How many names a module exports: declarations, `export { … }` lists, `export *` and a default. */
function exportsOf(text: string): number {
  const declared = text.match(
    /^export (?:default )?(?:declare )?(?:async )?(?:abstract )?(?:function\*?|const|let|var|class|type|interface|enum|namespace) (?=[\w$])/gm,
  );
  const defaults = text.match(/^export default (?!(?:async )?(?:function|class|abstract) )/gm);
  const listed = [...text.matchAll(/^export (?:type )?\{([^}]*)\}/gm)].flatMap((m) =>
    m[1].split(",").filter((name) => name.trim()),
  );
  const stars = text.match(/^export \* /gm);
  return (declared?.length ?? 0) + (defaults?.length ?? 0) + listed.length + (stars?.length ?? 0);
}

function measure(path: string) {
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  const isIndex = /(^|\/)index\.tsx?$/.test(path);
  return { lines, exports: isIndex ? 0 : exportsOf(text) };
}

const tooBig = ({ lines, exports }: { lines: number; exports: number }) => lines > MAX_LINES || exports > MAX_EXPORTS;

describe("one file, one job", () => {
  const files = sourceFiles(src).map((path) => ({ file: relative(root, path), ...measure(path) }));

  it(`keeps every source file to ${MAX_LINES} lines and ${MAX_EXPORTS} exports`, () => {
    const over = files
      .filter((f) => tooBig(f) && !(f.file in EXCEPTIONS))
      .map((f) => `${f.file}: ${f.lines} lines, ${f.exports} exports`);
    expect(over).toEqual([]);
  });

  it("only shrinks its list: a file split or small enough comes off it", () => {
    const byFile = new Map(files.map((f) => [f.file, f]));
    const stale = Object.keys(EXCEPTIONS).filter((file) => {
      const f = byFile.get(file);
      return !f || !tooBig(f);
    });
    expect(stale).toEqual([]);
  });

  it("says why each one is listed", () => {
    expect(Object.values(EXCEPTIONS).filter((why) => !REASONS.includes(why))).toEqual([]);
  });

  it("counts exports of every kind", () => {
    const text = [
      "export function a() {}",
      "export async function b() {}",
      "export const c = 1;",
      "export type D = string;",
      "export interface E {}",
      "export class F {}",
      "export { g, h as i };",
      "export type { J } from './j';",
      'export * from "./k";',
      "export default 1;",
      "function notExported() {}",
    ].join("\n");
    expect(exportsOf(text)).toBe(11);
  });
});
