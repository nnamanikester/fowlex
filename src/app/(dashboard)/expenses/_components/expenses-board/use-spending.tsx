"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ExpenseSheet } from "../expense-sheet";
import { SpendFlow } from "../spend-flow";
import { EquipmentFlow } from "../../../inventory/equipment/_components/equipment-flow";
import { type SpendDefaults, SpendSheet } from "../spend-sheet";
import { type CategoryView } from "@/lib/expenses/categories";
import type { ExpenseView } from "@/lib/expenses/service";
import type { ItemView } from "@/lib/inventory/items";
import { refreshWhenOnline } from "@/lib/offline/outbox";
import type { SupplierView } from "@/lib/suppliers/service";

/** Shared by the Expenses, Inventory and supplier pages: spending and paying, with the same sheets. */
export type SpendProps = {
  /** The farm's expense categories, with their names. */
  categories: CategoryView[];
  suppliers: SupplierView[];
  items: ItemView[];
  batches: { id: string; code: string }[];
  allBatches?: { id: string; code: string }[];
  /** The farm has incubators: spending can be charged to the hatchery. */
  hatchery?: boolean;
  today: string;
  canWrite: boolean;
  canPay: boolean;
  /** Owners: approve what managers spend above the approval limit. */
  canApprove?: boolean;
};

/** Opens the spend sheet, then the pay step when Paystack was chosen; and any expense's sheet. */
export function useSpending(
  props: SpendProps,
  initial: { spend?: SpendDefaults | null; open?: ExpenseView | null; pay?: boolean } = {},
  /** Opened from elsewhere (the flow host): a saved expense goes back to it, unless it's paid next. */
  onRecorded?: (expense: ExpenseView, message: string) => void,
) {
  const router = useRouter();
  const [spending, setSpending] = React.useState<SpendDefaults | null>(initial.spend ?? null);
  // Spending is a guided flow (spend-flow.tsx), equipment its own (equipment-flow.tsx); anything the
  // flow hands over, the full form.
  const [full, setFull] = React.useState(false);
  const spend = (defaults: SpendDefaults | null) => {
    setFull(false);
    setSpending(defaults);
  };
  const saved = (expense: ExpenseView, { pay }: { pay: boolean }) => {
    setSpending(null);
    if (onRecorded && !pay) return onRecorded(expense, `${expense.number} recorded.`);
    toast.success(`${expense.number} recorded.`);
    router.refresh();
    if (pay) setOpen({ expense, pay: true });
  };
  const [open, setOpen] = React.useState<{ expense: ExpenseView; pay: boolean } | null>(
    initial.open ? { expense: initial.open, pay: initial.pay ?? false } : null,
  );
  const sheets = (
    <>
      {spending &&
        (spending.category === "equipment" && !full ? (
          <EquipmentFlow
            suppliers={props.suppliers}
            today={props.today}
            onClose={() => setSpending(null)}
            onSaved={() => refreshWhenOnline(router)}
          />
        ) : full ? (
          <SpendSheet {...props} defaults={spending} onClose={() => setSpending(null)} onSaved={saved} />
        ) : (
          <SpendFlow
            {...props}
            defaults={spending}
            onClose={() => setSpending(null)}
            onSaved={saved}
            onFull={(defaults) => {
              setSpending(defaults);
              // Equipment has its own flow; the rest goes to the full form.
              setFull(defaults.category !== "equipment");
            }}
          />
        ))}
      {open && (
        <ExpenseSheet
          key={open.expense.id}
          expense={open.expense}
          categories={props.categories}
          suppliers={props.suppliers}
          items={props.items}
          batches={props.allBatches ?? props.batches}
          canWrite={props.canWrite}
          canPay={props.canPay}
          canApprove={props.canApprove ?? false}
          startPay={open.pay}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
  return {
    spend,
    show: (expense: ExpenseView) => setOpen({ expense, pay: false }),
    sheets,
    /** Something is open: spending, or an expense (its pay step). */
    active: !!spending || !!open,
  };
}
