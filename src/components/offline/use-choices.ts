"use client";

import * as React from "react";

import type { Choices } from "@/lib/offline/choices";
import { outboxOwner } from "@/lib/offline/outbox";
import { choicesKey, readSnapshot } from "@/lib/offline/snapshots";

/** What forms choose from on this phone, for the farm in view (null until read, or never kept). */
export function useChoices() {
  const [choices, setChoices] = React.useState<{ data: Choices; takenAt: string } | null>(null);
  React.useEffect(() => {
    let gone = false;
    void readSnapshot<Choices>(choicesKey(outboxOwner()?.farmId)).then((s) => !gone && setChoices(s));
    return () => {
      gone = true;
    };
  }, []);
  return choices;
}
