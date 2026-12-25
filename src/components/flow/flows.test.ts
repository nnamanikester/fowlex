import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every form in the business app becomes a guided flow (docs/flows.md, Phase 15): one question a
 * screen, built from src/components/flow. A screen that takes data in (a sheet or a form that sends
 * it) either is one (it uses the kit) or is named here with why it isn't yet. A new one fails this
 * test until it's a flow or says why; the list only shrinks, and one that has become a flow must
 * come off it.
 */

const LATER = "Still to become a flow (Phase 15.x).";

/** Screens that take data in and aren't flows yet, and why. */
const STILL_FORMS: Record<string, string> = {
  "app/(dashboard)/batches/_components/batch-sheet.tsx":
    "A batch's full form: editing one, and a breeder flock with cocks behind Chicks go in's “Use the full form”. Still to become a flow (Phase 15.x).",
  "app/(dashboard)/batches/[id]/_components/health-sheet.tsx":
    "The full form for fixing a health record already saved, or deleting it. New ones are the flow (health-flow.tsx).",
  "app/(dashboard)/contracts/_components/contract-sheet.tsx":
    "A contract already written: finishing or activating a draft, changing a running one (an owner approves), ending it early or deleting a draft. The full form for fixing things; a new one is the flow (contract-flow.tsx).",
  "app/(dashboard)/customers/_components/customer-sheet.tsx":
    "Changing a customer already saved, archiving or deleting one: the full form for fixing things. A new one is the flow (customer-flow.tsx).",
  "app/(dashboard)/expenses/_components/expense-sheet.tsx": LATER,
  "app/(dashboard)/expenses/_components/repeats-panel.tsx": LATER,
  "app/(dashboard)/expenses/_components/spend-sheet.tsx":
    "Spend money's full form, behind the flow's “Use the full form”: several items, delivery, a new item, a bank account typed in, equipment. Still to become a flow (Phase 15.x).",
  "app/(dashboard)/expenses/categories/_components/categories-board.tsx": LATER,
  "app/(dashboard)/expenses/check/_components/money-check.tsx": LATER,
  "app/(dashboard)/forecasts/what-if/_components/what-if.tsx": LATER,
  "app/(dashboard)/hatchery/_components/incubators.tsx":
    "Adding or changing an incubator: set up once, like a house, so it goes with the farm's settings (Phase 15.9).",
  "app/(dashboard)/inventory/_components/item-sheet.tsx":
    "Fixing an item already in the store, archiving or deleting it: the full form stays for putting things right. New items are the flow (add-item-flow.tsx).",
  "app/(dashboard)/inventory/equipment/_components/asset-sheet.tsx":
    "Fixing equipment already recorded, or deleting it: the full form stays for putting things right. New equipment and sold or scrapped are flows (equipment-flow.tsx, dispose-flow.tsx).",
  "app/(dashboard)/invoices/_components/invoice-sheet.tsx":
    "An invoice already made: sending it, paying it (the payment flow), voiding it, and a draft's discount, due day and note before it's sent. Making one is the flow (invoice-flow.tsx).",
  "app/(dashboard)/log/_components/log-form.tsx":
    "The daily log's full form, a link away to change a day or log more detail. Still to become a flow (Phase 15.x).",
  "app/(dashboard)/people/_components/employee-sheet.tsx":
    "Changing someone already added: every detail at once, marking them as left, giving them a Fowlex login. Adding someone is the flow (add-person-flow.tsx).",
  "app/(dashboard)/sales/_components/order-sheet.tsx":
    "An order once it's booked: change it, deliver it (weighed on the day) or delete it, and a new one with birds from several batches, behind the order flow's “Use the full form”. Still to become a flow (Phase 15.x).",
  "app/(dashboard)/settings/_components/settings-form.tsx": LATER,
  "app/(dashboard)/settings/brand/_components/brand-form.tsx": LATER,
  "app/(dashboard)/settings/farms/_components/farms-manager.tsx": LATER,
  "app/(dashboard)/settings/houses/_components/houses-manager.tsx": LATER,
  "app/(dashboard)/settings/users/_components/team-manager.tsx": LATER,
  "app/(dashboard)/suppliers/_components/supplier-sheet.tsx":
    "Changing a supplier already saved (their bank account too), archiving or deleting one: the full form for fixing things. A new one is the flow (supplier-flow.tsx).",
  "components/account/my-account.tsx": LATER,
  "components/help/contact-form.tsx": LATER,
  "components/help/write-back.tsx": LATER,
  "components/two-step/security-view.tsx": LATER,
  "components/two-step/setup.tsx": LATER,
  "components/wallet/wallet-panel.tsx": LATER,
  "components/wallet/withdraw-section.tsx": LATER,
};
/** How many there were when the list started (15.1): it may only go down. */
const MOST = 42;

const SRC = join(process.cwd(), "src");
const ROOTS = [join(SRC, "app", "(dashboard)"), join(SRC, "components")];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
  });
}

/** A sheet or a form, that sends what's in it. */
const takesData = (source: string) =>
  /<Sheet\b|<form\b|useFormik/.test(source) && /"POST"|"PATCH"|"PUT"|sendOrKeep|useFormik/.test(source);
const isFlow = (source: string) => source.includes('from "@/components/flow"');

const screens = ROOTS.flatMap((root) => files(root)).map((path) => ({
  path: relative(SRC, path),
  source: readFileSync(path, "utf8"),
}));

describe("data entry in the business app", () => {
  it("is a guided flow, or says why not yet", () => {
    const unlisted = screens
      .filter((s) => takesData(s.source) && !isFlow(s.source) && !(s.path in STILL_FORMS))
      .map((s) => s.path);
    expect(unlisted).toEqual([]);
  });

  it("lists only forms that are still forms: one that became a flow comes off", () => {
    const byPath = new Map(screens.map((s) => [s.path, s.source]));
    const stale = Object.keys(STILL_FORMS).filter((path) => {
      const source = byPath.get(path);
      return source === undefined || isFlow(source) || !takesData(source);
    });
    expect(stale).toEqual([]);
  });

  it("only ever lists fewer", () => {
    expect(Object.keys(STILL_FORMS).length).toBeLessThanOrEqual(MOST);
  });

  it("has flows built from the kit", () => {
    const flows = screens.filter((s) => isFlow(s.source)).map((s) => s.path);
    expect(flows).toEqual(
      expect.arrayContaining([
        "app/(dashboard)/inventory/_components/record-purchase.tsx",
        "app/(dashboard)/expenses/_components/spend-flow.tsx",
        "app/(dashboard)/log/_components/simple-log.tsx",
        "app/(dashboard)/inventory/_components/add-item-flow.tsx",
        "app/(dashboard)/inventory/_components/counts-to-check.tsx",
        "app/(dashboard)/inventory/[id]/_components/count-flow.tsx",
        "app/(dashboard)/inventory/[id]/_components/use-flow.tsx",
        "app/(dashboard)/inventory/[id]/_components/move-flow.tsx",
        "app/(dashboard)/inventory/equipment/_components/equipment-flow.tsx",
        "app/(dashboard)/inventory/equipment/_components/dispose-flow.tsx",
        "app/(dashboard)/people/_components/add-person-flow.tsx",
        "app/(dashboard)/people/[id]/_components/advance-flow.tsx",
        "app/(dashboard)/payroll/_components/pay-run-flow.tsx",
        "app/(dashboard)/payroll/_components/change-pay-flow.tsx",
        "app/(dashboard)/batches/_components/chicks-flow.tsx",
        "app/(dashboard)/batches/_components/pickup-flow.tsx",
        "app/(dashboard)/batches/[id]/_components/close-flow.tsx",
        "app/(dashboard)/hatchery/_components/set-eggs-flow.tsx",
        "app/(dashboard)/hatchery/_components/candle-flow.tsx",
        "app/(dashboard)/hatchery/_components/hatch-flow.tsx",
        "app/(dashboard)/sales/_components/sell-now-flow.tsx",
        "app/(dashboard)/sales/_components/order-flow.tsx",
        "app/(dashboard)/invoices/_components/payments-panel.tsx",
        "app/(dashboard)/customers/_components/customer-flow.tsx",
        "app/(dashboard)/suppliers/_components/supplier-flow.tsx",
        "app/(dashboard)/invoices/_components/invoice-flow.tsx",
        "app/(dashboard)/contracts/_components/contract-flow.tsx",
        "app/(dashboard)/batches/[id]/_components/health-flow.tsx",
      ]),
    );
  });
});
