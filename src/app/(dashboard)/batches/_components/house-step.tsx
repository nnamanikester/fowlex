"use client";

import * as React from "react";

import { type PickAdd, PickStep } from "@/components/flow";
import { Button } from "@/components/ui/button";

export type HouseChoice = {
  id: string;
  name: string;
  /** Birds in it now: none means it's free for new chicks. */
  birds: number;
  /** How many it holds, when known. */
  capacity?: number;
};

const n = (x: number) => x.toLocaleString("en-NG");

/** The houses new chicks can go into: the empty ones first, with the others a tap away only when asked for. */
export function HouseStep({
  houses,
  value,
  onPick,
  add,
}: {
  houses: HouseChoice[];
  value: string | null;
  onPick: (id: string) => void;
  /** A new house, added from here (where the flow host offers it). */
  add?: PickAdd<"house">;
}) {
  const empty = houses.filter((h) => h.birds === 0);
  const inUse = houses.filter((h) => h.birds > 0);
  // A house with birds in it is offered only when asked for (or when it's the one chosen).
  const [all, setAll] = React.useState(() => !empty.length || inUse.some((h) => h.id === value));
  const shown = all ? [...empty, ...inUse] : empty;
  return (
    <div className="space-y-3">
      {!empty.length && inUse.length > 0 && (
        <p className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base text-fg">
          Every house has birds in it now. Choose one only if the new chicks can share it.
        </p>
      )}
      <PickStep
        label="Search houses"
        value={value}
        onPick={onPick}
        add={add}
        options={shown.map((h) => ({
          id: h.id,
          title: h.name,
          detail:
            h.birds > 0 ? `Has ${n(h.birds)} birds in it` : h.capacity ? `Empty · holds ${n(h.capacity)}` : "Empty",
        }))}
      />
      {!all && inUse.length > 0 && (
        <Button variant="ghost" fullWidth changes={false} onClick={() => setAll(true)}>
          Show the houses with birds in them
        </Button>
      )}
    </div>
  );
}
