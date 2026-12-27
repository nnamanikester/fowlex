"use client";

import type * as React from "react";

import { ForecastsBoard } from "./forecasts-board";
import { Snapshotted } from "@/components/offline/snapshot-part";

/*
 * The forecasts as this phone last saw them (docs/offline.md, "Money pages, reports and forecasts"):
 * drawn from the server with a signal and kept; with none, what was kept, "As of 09:14".
 */
type Board = React.ComponentProps<typeof ForecastsBoard>;

export function ForecastsOnPhone({ farmKey, at, ...board }: Board & { farmKey: string | null; at: string }) {
  return (
    <Snapshotted
      snapshot={{ farm: farmKey, part: "forecasts.board", args: { measure: board.measure, ahead: board.ahead } }}
      live={board}
      at={at}
    >
      {(b) => <ForecastsBoard {...b} />}
    </Snapshotted>
  );
}
