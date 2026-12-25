"use client";

import * as React from "react";
import { ArrowLeft, PencilLine } from "lucide-react";

import { LogForm } from "./log-form";
import { type Logged, SimpleLog } from "./simple-log";
import { Button } from "@/components/ui/button";

/**
 * The daily log: the simple screen, one question at a time, for everyone. Changing a day already
 * logged (or what the simple screen doesn't ask: water, egg sizes, a breeder flock's cocks, feed in
 * kg) opens the full form, from a quiet link under it ("Change a day, or log more detail"), and goes back when it's done.
 */
export function LogScreens({ logged, ...props }: React.ComponentProps<typeof LogForm> & { logged: Logged[] }) {
  const [changing, setChanging] = React.useState(false);
  if (changing)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" changes={false} onClick={() => setChanging(false)}>
          <ArrowLeft />
          Back to the daily log
        </Button>
        <LogForm {...props} />
      </div>
    );
  return (
    <div className="space-y-6">
      <SimpleLog
        batches={props.batches}
        logged={logged}
        marks={props.marks ?? []}
        feeds={props.feeds ?? []}
        health={props.health ?? []}
        stock={props.stock ?? []}
        today={props.today}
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
