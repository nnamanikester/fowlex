"use client";

import { CloudOff } from "lucide-react";

import { waitingLogFor } from "@/lib/logs/offline";

import { type SimpleLogModel } from "./simple-log-actions";

/** This batch's days are already logged on this phone, waiting to send: saving changes that log. */
export function WaitingNotice({ m }: { m: SimpleLogModel }) {
  const { waitingLogs, batch, period, at } = m;
  const waiting = batch && period && waitingLogFor(waitingLogs, batch.id, period.from, period.to);
  if (!waiting || at === "batch" || at === "period") return null;
  return (
    <p
      role="status"
      className="flex items-center gap-3 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-fg"
    >
      <CloudOff className="size-5 shrink-0 text-warning-fg" aria-hidden />
      This is already logged on this phone, waiting to send. Saving changes it.
    </p>
  );
}
