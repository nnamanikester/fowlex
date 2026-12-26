"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Panel } from "@/components/kit";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { apiRequest } from "@/lib/auth/client";
import type { ItemView } from "@/lib/inventory/items";
import { CATEGORY_LABELS, trackingOf } from "@/lib/inventory/rules";

/**
 * How an item's use is recorded (Phase 14). Feed, litter, fuel and the other everyday things are
 * counted: people say what's left and Fowlex shares what was used across the batches. A farm that
 * would rather log one every day turns it on here, and the daily log asks for it again. Drugs and
 * vaccines are always given to one batch, through its health record. Eggs, chicks and equipment
 * show nothing: they stay as they are.
 */
export function ItemTracking({ item, canWrite }: { item: ItemView; canWrite: boolean }) {
  const router = useRouter();
  const tracking = trackingOf(item);
  const [logDaily, setLogDaily] = React.useState(tracking === "log");
  const [busy, setBusy] = React.useState(false);
  if (tracking === "kept") return null;

  if (tracking === "batch")
    return (
      <Panel title="How it's used" label="How it's used">
        <p className="text-sm text-fg-muted">
          {CATEGORY_LABELS[item.category]} are given to one batch at a time, so the dose and the days before the birds
          can be sold are kept. Record each one on the batch&apos;s <b className="text-fg">Health</b> tab, or in the
          daily log when it asks about medicine. Open it from{" "}
          <Link href="/batches" className="focus-ring rounded font-semibold text-brand-fg underline">
            Batches
          </Link>
          .
        </p>
      </Panel>
    );

  const change = async (next: boolean) => {
    setBusy(true);
    setLogDaily(next);
    try {
      await apiRequest(`/api/inventory/items/${item.id}/log-daily`, "PATCH", { logDaily: next });
      toast.success(
        next ? `The daily log asks for ${item.name} again.` : `${item.name} is counted now, not logged every day.`,
      );
      router.refresh();
    } catch (error) {
      setLogDaily(!next);
      toast.error((error as { message?: string }).message ?? "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="How it's used" label="How it's used">
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">
          {logDaily
            ? "Logged every day: the daily log asks how much was used, for each batch."
            : "Counted: nobody measures it as they use it. Say what's left when you count the store, and the use is shared across the batches that had birds."}
        </p>
        {canWrite && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-semibold text-fg">Log it in the daily log every day</span>
            <ToggleSwitch
              checked={logDaily}
              onChange={change}
              disabled={busy}
              ariaLabel={`Log ${item.name} in the daily log every day`}
            />
          </div>
        )}
      </div>
    </Panel>
  );
}
