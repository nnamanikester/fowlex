"use client";

import * as React from "react";
import { ArrowLeft, PencilLine } from "lucide-react";

import { type FeedStock, LogForm, type SupplyStock } from "./log-form";
import { type Logged, SimpleLog } from "./simple-log";
import { Button } from "@/components/ui/button";
import type { BatchView } from "@/lib/batches/service";
import type { HealthView } from "@/lib/health/service";
import type { BagMark } from "@/lib/logs/rules/bags";
import type { LogView } from "@/lib/logs/service";
import { useLater } from "@/lib/use-later";

/** The farm's logs so far, as the forms use them. */
export type LogsSoFar = { recent: LogView[]; marks: BagMark[]; logged: Logged[] };
/** What's in the store to log from. */
export type LogStock = { feeds: FeedStock[]; stock: SupplyStock[] };

const NO_LOGS: LogsSoFar = { recent: [], marks: [], logged: [] };
const NO_HEALTH: HealthView[] = [];
const NO_STOCK: LogStock = { feeds: [], stock: [] };
const NOTHING_YET = { logs: NO_LOGS, health: NO_HEALTH, stock: NO_STOCK };

/**
 * The daily log: the simple screen, one question at a time, for everyone. Changing a day already
 * logged (or what the simple screen doesn't ask: water, egg sizes, a breeder flock's cocks, feed in
 * kg) opens the full form, from a quiet link under it ("Change a day, or log more detail"), and goes back when it's done.
 *
 * It shows as soon as the batches are known (17.4); the logs so far, the health record and the
 * stock (`later`, sent on their way by the server) fill in as each arrives.
 */
export function LogScreens({
  batches,
  today,
  later = NOTHING_YET,
}: {
  batches: BatchView[];
  today: string;
  later?: {
    logs: Promise<LogsSoFar> | LogsSoFar;
    health: Promise<HealthView[]> | HealthView[];
    stock: Promise<LogStock> | LogStock;
  };
}) {
  const [changing, setChanging] = React.useState(false);
  const { recent, marks, logged } = useLater(later.logs, NO_LOGS);
  const health = useLater(later.health, NO_HEALTH);
  const { feeds, stock } = useLater(later.stock, NO_STOCK);
  if (changing)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" changes={false} onClick={() => setChanging(false)}>
          <ArrowLeft />
          Back to the daily log
        </Button>
        <LogForm
          batches={batches}
          recent={recent}
          marks={marks}
          health={health}
          feeds={feeds}
          stock={stock}
          today={today}
        />
      </div>
    );
  return (
    <div className="space-y-6">
      <SimpleLog
        batches={batches}
        logged={logged}
        marks={marks}
        feeds={feeds}
        health={health}
        stock={stock}
        today={today}
      />
      <div className="flex justify-center">
        <Button variant="ghost" size="sm" changes={false} onClick={() => setChanging(true)}>
          <PencilLine />
          Change a day, or log more detail
        </Button>
      </div>
    </div>
  );
}
