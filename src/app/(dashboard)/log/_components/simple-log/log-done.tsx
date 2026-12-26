"use client";

import { CircleCheck, CloudOff } from "lucide-react";

import { InstallBanner } from "@/components/install/install-banner";
import { NotifyNudge } from "@/components/notify/notify-nudge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type SimpleLogModel } from "./simple-log-actions";

/** The log saved (or kept on the phone): what it said, and logging again. */
export function LogDone({ m, done }: { m: SimpleLogModel; done: NonNullable<SimpleLogModel["done"]> }) {
  const { batches, reset } = m;
  return (
    <>
      <div className="mx-auto max-w-md space-y-6 py-6 text-center">
        <span
          className={cn(
            "mx-auto grid size-20 place-items-center rounded-full",
            done.offline ? "bg-warning-subtle text-warning-fg" : "bg-success-subtle text-success-fg",
          )}
        >
          {done.offline ? (
            <CloudOff className="size-10" aria-hidden />
          ) : (
            <CircleCheck className="size-10" aria-hidden />
          )}
        </span>
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold text-fg-heading">
            {done.offline ? "Saved on this phone" : "Saved"}
          </h2>
          {done.offline && <p className="text-fg-muted">There&apos;s no signal. It sends by itself when there is.</p>}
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
