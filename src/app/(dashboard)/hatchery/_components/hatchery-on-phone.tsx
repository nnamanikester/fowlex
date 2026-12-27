"use client";

import type * as React from "react";

import { HatcheryBoard } from "./hatchery-board";
import { Incubators } from "./incubators";
import { Snapshotted } from "@/components/offline/snapshot-part";

/*
 * The hatchery as this phone last saw it (docs/offline.md, "Stock, the store count and the
 * hatchery"): the calendar with every setting, and the incubators, drawn from their snapshots with
 * no signal, "As of 09:14".
 */
type Where = { farm: string; at: string };

export function HatcheryOnPhone({
  farm,
  at,
  data,
  period,
  ...board
}: Where & React.ComponentProps<typeof HatcheryBoard>) {
  return (
    <Snapshotted
      snapshot={{ farm, part: "hatchery.calendar", args: { from: period.from, to: period.to } }}
      live={data}
      at={at}
    >
      {(kept) => <HatcheryBoard data={kept} period={period} {...board} />}
    </Snapshotted>
  );
}

export function IncubatorsOnPhone({ farm, at, incubators, ...rest }: Where & React.ComponentProps<typeof Incubators>) {
  return (
    <Snapshotted snapshot={{ farm, part: "hatchery.incubators" }} live={incubators} at={at}>
      {(kept) => <Incubators incubators={kept} {...rest} />}
    </Snapshotted>
  );
}
