"use client";

import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PlacementWarning } from "@/lib/batches/service";

/**
 * What to check before placing or booking (a full house, a house in use…), with the choice to go
 * back or go ahead. It sits in the sheet's footer, where the button that raised it was, so it's in
 * view without scrolling up.
 */
export function PlacementCheck({
  warnings,
  busy,
  goLabel,
  onBack,
  onGo,
}: {
  warnings: PlacementWarning[];
  busy: boolean;
  goLabel: string;
  onBack: () => void;
  onGo: () => void;
}) {
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-warning-line bg-warning-subtle p-4">
      <p className="flex items-center gap-2 font-bold text-warning-fg">
        <TriangleAlert className="size-4" aria-hidden /> Check before going ahead
      </p>
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg">
        {warnings.map((w) => (
          <li key={w.code}>{w.message}</li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={busy} onClick={onBack}>
          Change details
        </Button>
        <Button loading={busy} onClick={onGo}>
          {goLabel}
        </Button>
      </div>
    </div>
  );
}
