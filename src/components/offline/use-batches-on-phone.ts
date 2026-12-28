"use client";

import * as React from "react";

import { useChoices } from "./use-choices";
import type { BatchView } from "@/lib/batches/service/views";
import { batchesOnPhone } from "@/lib/batches/on-phone";
import { useOutbox } from "@/lib/offline/outbox";

/**
 * The server's batches and those placed on this phone with no signal, growing now (not booked ahead):
 * a batch made offline is used offline (docs/offline.md, "Batches and houses").
 */
export function useBatchesOnPhone(fromServer: BatchView[], today: string) {
  const { queued } = useOutbox();
  const choices = useChoices();
  const houses = choices?.data.houses;
  return React.useMemo(() => {
    const known = new Set(fromServer.map((b) => b.id));
    const waiting = batchesOnPhone(queued, houses ?? [], today).filter(
      (b) => !known.has(b.id) && (b.phase === "active" || b.phase === "selling"),
    );
    return waiting.length ? [...fromServer, ...waiting] : fromServer;
  }, [fromServer, queued, houses, today]);
}
