"use client";

import * as React from "react";

import { setActingFarm } from "@/lib/farms/acting";

const FarmContext = React.createContext<string | null>(null);

/** The farm the screen around this is about (a record's, a row's, a form's), if any. */
export const useOnFarm = () => React.useContext(FarmContext);

/**
 * Marks part of a screen as one farm's while every farm is in view: a record opened on its farm, a
 * row of a list, a form whose farm was picked. Touching anything inside (a tap, a key, sending a
 * form, in a sheet opened from it too) makes the farm the one the next request names, so it's
 * written there. `farmId` null marks a part that's no farm's (the whole page, around the rest).
 * Takes no room of its own.
 */
export function OnFarm({ farmId, children }: { farmId: string | null; children: React.ReactNode }) {
  // Outer ones go first as an event comes down, so the innermost farm is the one that counts.
  const mark = React.useCallback(() => setActingFarm(farmId), [farmId]);
  return (
    <FarmContext value={farmId}>
      <div
        className="contents"
        onPointerDownCapture={mark}
        onKeyDownCapture={mark}
        onClickCapture={mark}
        onSubmitCapture={mark}
        onFocusCapture={mark}
      >
        {children}
      </div>
    </FarmContext>
  );
}
