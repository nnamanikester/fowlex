"use client";

import { CircleAlert, CircleCheck } from "lucide-react";

import { Choice, Question } from "@/components/flow";

import { type SimpleLogModel } from "./simple-log-actions";

/** Was everything normal. */
export function NormalStep({ m }: { m: SimpleLogModel }) {
  const { normal, setNormal, at, layer, due, asksFeed, go, when } = m;
  return (
    <>
      {at === "normal" && (
        <Question title={`Was everything normal ${when}?`} hint="No birds sick, none died.">
          <div className="grid gap-3">
            <Choice
              selected={normal === true}
              tone="success"
              onSelect={() => {
                setNormal(true);
                // The next question all fine: eggs, the feed if it's logged, the vaccines due, else the check.
                go(layer ? "eggs" : asksFeed ? "feed" : due.length ? "vaccines" : "check");
              }}
              title="Yes, all fine"
              icon={<CircleCheck aria-hidden />}
            />
            <Choice
              selected={normal === false}
              tone="warning"
              onSelect={() => {
                setNormal(false);
                go("counts");
              }}
              title="No, something happened"
              detail="Some birds fell sick or died"
              icon={<CircleAlert aria-hidden />}
            />
          </div>
        </Question>
      )}
    </>
  );
}
