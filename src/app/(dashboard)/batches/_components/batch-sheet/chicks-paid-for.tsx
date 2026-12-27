"use client";

import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";

import { type PaidBy } from "./helpers";

/** How a new batch's chicks were paid for, recorded as its expense. */
export function ChicksPaidFor({ paidBy, setPaidBy }: { paidBy: PaidBy; setPaidBy: (v: PaidBy) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-fg">The chicks: paid for?</p>
      <Segmented
        label="The chicks: paid for?"
        className="w-full"
        value={paidBy === "later" ? "later" : "paid"}
        onChange={(next) => setPaidBy(next === "later" ? "later" : "transfer")}
        options={[
          { value: "paid", label: "Paid already" },
          { value: "later", label: "Owed to the hatchery" },
        ]}
      />
      {paidBy !== "later" && (
        <Select aria-label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value as typeof paidBy)}>
          <option value="transfer">Bank transfer</option>
          <option value="cash">Cash</option>
          <option value="pos">POS</option>
        </Select>
      )}
      <p className="text-xs text-fg-muted">
        Recorded under Expenses as the batch&apos;s chicks.
        {paidBy === "later" ? " An owner can pay the hatchery from there." : ""}
      </p>
    </div>
  );
}
