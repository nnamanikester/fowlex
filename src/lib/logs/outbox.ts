"use client";

import * as React from "react";

import { type Outgoing, useOutbox } from "@/lib/offline/outbox";

/**
 * The daily log's view of the phone's outbox (`@/lib/offline/outbox`): the logs waiting for a
 * signal, and those refused. Everything else recorded offline waits in the same outbox.
 */
export type Queued = { requestId: string; body: Record<string, unknown>; label: string; savedAt: string };
export type Failed = Queued & { message: string };

const LOGS = "/api/logs";
const asLog = (q: Outgoing): Queued => ({
  requestId: q.requestId,
  body: q.body,
  label: q.label,
  savedAt: q.savedAt,
});

export function useLogOutbox({ onSent }: { onSent?: (count: number) => void } = {}) {
  const outbox = useOutbox({
    onSent: (sent) => {
      const logs = sent.filter((s) => s.url === LOGS).length;
      if (logs) onSent?.(logs);
    },
  });
  const queued = React.useMemo(() => outbox.queued.filter((q) => q.url === LOGS).map(asLog), [outbox.queued]);
  const failed = React.useMemo(
    () => outbox.failed.filter((f) => f.url === LOGS).map((f) => ({ ...asLog(f), message: f.message })),
    [outbox.failed],
  );
  const enqueue = React.useCallback((item: Queued) => outbox.enqueue({ ...item, url: LOGS }), [outbox]);
  return { queued, failed, sending: outbox.sending, enqueue, flush: outbox.flush, dismiss: outbox.dismiss };
}
