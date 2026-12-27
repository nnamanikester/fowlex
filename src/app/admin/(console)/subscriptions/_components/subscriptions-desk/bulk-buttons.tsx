"use client";

import { CalendarClock } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { DeskRow } from "@/lib/billing/desk";

import { isAre, onTrial, renews } from "./bulk-words";

/**
 * The bulk bar's changes: each opens only when some ticked rows can take it; otherwise it stays,
 * locked, saying why ("None of the 3 ticked are on trial").
 */
export function BulkButtons({
  rows,
  clear,
  onOpen,
}: {
  rows: DeskRow[];
  clear: () => void;
  onOpen: (b: { action: "extend_trial" | "move_charge"; rows: DeskRow[]; clear: () => void }) => void;
}) {
  const trials = rows.filter(onTrial).length;
  const active = rows.filter(renews).length;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={!trials}
        reason={trials ? undefined : `None of the ${rows.length} ticked ${isAre(rows.length)} on trial.`}
        onClick={() => onOpen({ action: "extend_trial", rows, clear })}
      >
        Extend trials{trials && trials < rows.length ? ` (${trials})` : ""}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={!active}
        reason={active ? undefined : `None of the ${rows.length} ticked ${isAre(rows.length)} active, so none renews.`}
        onClick={() => onOpen({ action: "move_charge", rows, clear })}
      >
        <CalendarClock aria-hidden /> Move next charge{active && active < rows.length ? ` (${active})` : ""}
      </Button>
    </>
  );
}
