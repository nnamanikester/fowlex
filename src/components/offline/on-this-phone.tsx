"use client";

import * as React from "react";
import { CloudOff } from "lucide-react";

import { type Outgoing, useOutbox } from "@/lib/offline/outbox";
import { cn } from "@/lib/utils";

/**
 * The saves still on this phone that match (by where they go, or a test of their own): what a
 * list shows marked "On this phone" until they land, and what a total counts as "about".
 */
export function useWaiting(match: string | ((q: Outgoing) => boolean)) {
  const { queued } = useOutbox();
  return React.useMemo(
    () => queued.filter((q) => (typeof match === "string" ? q.url === match : match(q))),
    [queued, match],
  );
}

/**
 * Where one save is now: still on this phone, refused by the server, or sent (gone from the
 * outbox). A done screen says "Saved on this phone" only while it's true.
 */
export function useSaveState(requestId: string | null | undefined): "waiting" | "refused" | "sent" {
  const { queued, failed } = useOutbox();
  // Sent only once it's been seen waiting and then gone: never before the outbox has it.
  const [seen, setSeen] = React.useState<string | null>(null);
  const waiting = !!requestId && queued.some((q) => q.requestId === requestId);
  if (waiting && seen !== requestId) setSeen(requestId);
  if (!requestId) return "sent";
  if (waiting) return "waiting";
  if (failed.some((f) => f.requestId === requestId)) return "refused";
  return seen === requestId ? "sent" : "waiting";
}

/** A record that's on this phone and not sent yet. */
export function OnThisPhone({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-warning-subtle px-2 py-0.5 text-xs font-semibold text-warning-fg",
        className,
      )}
    >
      <CloudOff className="size-3" aria-hidden />
      On this phone
    </span>
  );
}

/** A total that counts what's on this phone too: "about" until the server agrees. */
export function About({ waiting, children }: { waiting: boolean; children: React.ReactNode }) {
  return waiting ? (
    <span>
      <span className="text-fg-muted">about </span>
      {children}
    </span>
  ) : (
    <>{children}</>
  );
}
