"use client";

import * as React from "react";

import { ConfirmSentence, FlowDone, FlowSheet } from "@/components/flow";
import { Button } from "@/components/ui/button";

import type { SellNowState } from "./use-sell-now";

/** With no signal: the sale kept on this phone, to be sent when the signal is back. */
export function QueuedDone({ s }: { s: SellNowState }) {
  const { queued, onClose, requestId } = s;
  return (
    <FlowSheet title="Sell now" onClose={onClose} step="done" order={["done"]}>
      <FlowDone
        offline
        requestId={requestId}
        actions={
          <Button size="lg" fullWidth onClick={onClose}>
            Done
          </Button>
        }
      >
        <ConfirmSentence>{queued}</ConfirmSentence>
      </FlowDone>
    </FlowSheet>
  );
}
