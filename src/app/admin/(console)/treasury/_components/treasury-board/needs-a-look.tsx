"use client";

import { CircleCheck, Clock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { type Open, when } from "./helpers";

/** Money waiting for Paystack and the reconcile, each calm when there's nothing to do. */
export function NeedsALook({
  view,
  money,
  onOpen,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  onOpen: (o: Open) => void;
}) {
  const waitingKobo = view.waiting.reduce((n, w) => n + w.amountKobo, 0);
  const r = view.reconcile;
  const items = [
    view.waiting.length
      ? {
          key: "waiting",
          tone: "warn" as const,
          text: `${counted(view.waiting.length, "payment")} waiting for Paystack · ${money(waitingKobo)}`,
          action: "Review",
          open: "waiting" as const,
        }
      : { key: "waiting", tone: "ok" as const, text: "Nothing is waiting for Paystack", action: null, open: null },
    !r
      ? {
          key: "reconcile",
          tone: "info" as const,
          text: "Not reconciled yet: it runs every day once the wallets are open",
          action: "Open",
          open: "reconcile" as const,
        }
      : r.differences.length || !r.ledgerMatches
        ? {
            key: "reconcile",
            tone: "warn" as const,
            text: r.differences.length
              ? `${counted(r.differences.length, "difference")} to put right`
              : "The platform wallet's lines don't add up",
            action: "Review",
            open: "reconcile" as const,
          }
        : {
            key: "reconcile",
            tone: "ok" as const,
            text: `Reconciled ${when(r.at)}: everything matches`,
            action: "Open",
            open: "reconcile" as const,
          },
  ];
  return (
    <section aria-label="Needs a look" className="grid gap-3 md:grid-cols-2">
      {items.map((i) => (
        <div
          key={i.key}
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            i.tone === "warn"
              ? "border-warning-line bg-warning-subtle text-warning-fg"
              : "border-line bg-surface text-fg",
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {i.tone === "ok" ? (
              <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
            ) : (
              <Clock className="size-4 shrink-0" aria-hidden />
            )}
            <span className="font-medium">{i.text}</span>
          </span>
          {i.action && i.open && (
            <Button size="sm" variant="secondary" onClick={() => onOpen(i.open)} aria-label={`${i.action}: ${i.text}`}>
              {i.action}
            </Button>
          )}
        </div>
      ))}
    </section>
  );
}
