"use client";

import * as React from "react";

import { ConfirmSentence, FlowDone, FlowSheet } from "@/components/flow";
import { Button } from "@/components/ui/button";

/** Saved: the sentence of what was recorded, and Done. */
export function HealthDone({
  title,
  help,
  done,
  onClose,
}: {
  title: string;
  help: React.ReactNode;
  done: { sentence: string; offline: boolean; requestId?: string };
  onClose: () => void;
}) {
  return (
    <FlowSheet title={title} onClose={onClose} step="done" order={["done"]} help={help}>
      <FlowDone
        offline={done.offline}
        requestId={done.requestId}
        actions={
          <Button size="lg" fullWidth onClick={onClose}>
            Done
          </Button>
        }
      >
        <ConfirmSentence>{done.sentence}</ConfirmSentence>
      </FlowDone>
    </FlowSheet>
  );
}
