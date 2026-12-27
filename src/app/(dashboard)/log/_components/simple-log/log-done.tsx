"use client";

import { CircleCheck, CloudOff } from "lucide-react";

import { InstallBanner } from "@/components/install/install-banner";
import { NOT_SENT, SAVED_ON_PHONE } from "@/components/flow";
import { useSaveState } from "@/components/offline/on-this-phone";
import { NotifyNudge } from "@/components/notify/notify-nudge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type SimpleLogModel } from "./simple-log-actions";

/** The log saved (or kept on the phone): what it said, and logging again. */
export function LogDone({ m, done }: { m: SimpleLogModel; done: NonNullable<SimpleLogModel["done"]> }) {
  const { batches, reset } = m;
  // Kept on the phone, and still there: once it has sent, it says so.
  const state = useSaveState(done.offline ? done.requestId : null);
  const onPhone = done.offline && state !== "sent";
  return (
    <>
      <div className="mx-auto max-w-md space-y-6 py-6 text-center">
        <span
          className={cn(
            "mx-auto grid size-20 place-items-center rounded-full",
            onPhone ? "bg-warning-subtle text-warning-fg" : "bg-success-subtle text-success-fg",
          )}
        >
          {onPhone ? <CloudOff className="size-10" aria-hidden /> : <CircleCheck className="size-10" aria-hidden />}
        </span>
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold text-fg-heading">
            {state === "refused" ? "Not sent" : onPhone ? "Saved on this phone" : done.offline ? "Sent" : "Saved"}
          </h2>
          {onPhone && <p className="text-fg-muted">{state === "refused" ? NOT_SENT : SAVED_ON_PHONE}</p>}
        </div>
        <ul className="space-y-1 text-left text-lg text-fg">
          {done.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <Button size="lg" fullWidth onClick={reset}>
          {batches.length > 1 ? "Log another batch" : "Log again"}
        </Button>
        {/* The calm moment to suggest the home screen and reminders: the day's log is in. */}
        {!done.offline && <NotifyNudge />}
        <InstallBanner placement="after-log" />
      </div>
    </>
  );
}
