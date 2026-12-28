"use client";

import type * as React from "react";

import { WhatIf } from "./what-if";
import { Snapshotted } from "@/components/offline/snapshot-part";

/*
 * The what-if planner as this phone last saw it: its numbers are kept, and the plan is worked out on
 * the phone from them (`plan`, the same as the server's), so it answers with no signal too.
 */
type Planner = React.ComponentProps<typeof WhatIf>;

export function WhatIfOnPhone({ farm, at, ...planner }: Planner & { farm: string | null; at: string }) {
  return (
    <Snapshotted snapshot={{ farm, part: "forecasts.what-if" }} live={planner} at={at}>
      {(p) => <WhatIf {...p} />}
    </Snapshotted>
  );
}
