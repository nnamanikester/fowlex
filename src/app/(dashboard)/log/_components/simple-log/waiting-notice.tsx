"use client";

import { CloudOff } from "lucide-react";

import { type SimpleLogModel } from "./simple-log-actions";

/** Logs waiting on this phone for a signal. */
export function WaitingNotice({ m }: { m: SimpleLogModel }) {
  const { outbox } = m;
  return (
    <>
      {outbox.queued.length > 0 && (
        <p
          role="status"
          className="flex items-center gap-3 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-fg"
        >
          <CloudOff className="size-5 shrink-0 text-warning-fg" aria-hidden />
          {outbox.queued.length === 1 ? "1 log is" : `${outbox.queued.length} logs are`} waiting on this phone for a
          signal.
        </p>
      )}
    </>
  );
}
