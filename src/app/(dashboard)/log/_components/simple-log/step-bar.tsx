"use client";

import { ArrowLeft, ArrowRight, CircleCheck } from "lucide-react";

import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";

import { type SimpleLogModel } from "./simple-log-actions";

/** What stops the step, Back, and Next or Save. */
export function StepBar({ m }: { m: SimpleLogModel }) {
  const { at, tried, busy, failure, index, back, blocker, save, choosing, next } = m;
  return (
    <>
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 space-y-2 bg-canvas/90 px-4 py-3 backdrop-blur-md md:mx-0 md:px-0 lg:bottom-0">
        {tried && blocker[at] ? (
          <p
            role="alert"
            className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base text-fg"
          >
            {blocker[at]}
          </p>
        ) : (
          <ActionFeedback action={{ failure }} />
        )}
        <div className="flex gap-3">
          {index > 0 && (
            <Button size="lg" variant="secondary" onClick={back} disabled={busy} aria-label="Back">
              <ArrowLeft />
            </Button>
          )}
          {at === "check" ? (
            <Button size="lg" fullWidth loading={busy} onClick={() => void save()}>
              <CircleCheck /> Save
            </Button>
          ) : (
            !choosing && (
              <Button size="lg" fullWidth onClick={next}>
                Next <ArrowRight />
              </Button>
            )
          )}
        </div>
      </div>
    </>
  );
}
