"use client";

import * as React from "react";
import { ClipboardList, ListChecks } from "lucide-react";

import { LogForm } from "./log-form";
import { type Logged, SimpleLog } from "./simple-log";
import { Button } from "@/components/ui/button";
import { useStored } from "@/lib/use-stored";

const KEY = "fowlex_log_screen";

/**
 * The daily log, two ways: the simple screen (one question at a time, for the farm hands) or the
 * detailed one. Staff open on the simple screen and everyone else on the detailed; each person's
 * choice is remembered on their phone.
 */
export function LogScreens({
  simpleFirst,
  logged,
  ...props
}: React.ComponentProps<typeof LogForm> & { simpleFirst: boolean; logged: Logged[] }) {
  const [screen, setScreen] = useStored(KEY, simpleFirst ? "simple" : "detailed");
  const simple = screen === "simple";
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setScreen(simple ? "detailed" : "simple")}>
          {simple ? <ClipboardList /> : <ListChecks />}
          {simple ? "Use the detailed log" : "Use the simple log"}
        </Button>
      </div>
      {simple ? (
        <SimpleLog
          batches={props.batches}
          logged={logged}
          marks={props.marks ?? []}
          feeds={props.feeds ?? []}
          health={props.health ?? []}
          stock={props.stock ?? []}
          today={props.today}
        />
      ) : (
        <LogForm {...props} />
      )}
    </div>
  );
}
