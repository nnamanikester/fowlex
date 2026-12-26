"use client";

import { Choice, Question } from "@/components/flow";
import { Button } from "@/components/ui/button";

import { type SimpleLogModel } from "./simple-log-actions";
import { StoreCounts } from "./store-counts";

/** Anything else used from the store. */
export function UsedStep({ m }: { m: SimpleLogModel }) {
  const { usedAny, setUsedAny, usedQty, setUsedQty, usedPart, setUsedPart, at, usable, go } = m;
  return (
    <>
      {at === "used" && (
        <Question
          title="Did you use anything else from the store?"
          hint={`What you log every day: ${usable.map((i) => i.name).join(", ")}.`}
        >
          {usedAny !== true ? (
            <div className="grid gap-3">
              <Choice
                selected={usedAny === false}
                onSelect={() => {
                  setUsedAny(false);
                  go("weight");
                }}
                title="No"
              />
              <Choice
                selected={false}
                onSelect={() => setUsedAny(true)}
                title="Yes"
                disabledReason={usable.length ? undefined : "Nothing is in the store to use."}
              />
            </div>
          ) : (
            <div className="space-y-6">
              <StoreCounts items={usable} qty={usedQty} onQty={setUsedQty} part={usedPart} onPart={setUsedPart} />
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  setUsedAny(false);
                  setUsedQty({});
                  setUsedPart({});
                  go("weight");
                }}
              >
                I didn&apos;t use anything
              </Button>
            </div>
          )}
        </Question>
      )}
    </>
  );
}
