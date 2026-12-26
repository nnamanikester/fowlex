"use client";

import { MoreDetail, Question } from "@/components/flow";
import { Button } from "@/components/ui/button";

import { type SimpleLogModel } from "./simple-log-actions";

/** The check before saving: the log in plain words. */
export function CheckStep({ m }: { m: SimpleLogModel }) {
  const { at, setMore, extras, go, summary } = m;
  return (
    <>
      {at === "check" && (
        <Question title="Is this right?">
          <ul className="space-y-2 rounded-2xl border border-line bg-surface p-5 text-lg text-fg" data-confirm>
            {summary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {!extras && (
            <MoreDetail label="Medicine, something used, a weight or a note?">
              <p className="text-base text-fg-muted">Add them to this log before it&apos;s saved.</p>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  setMore(true);
                  go("medicine");
                }}
              >
                Add more to this log
              </Button>
            </MoreDetail>
          )}
        </Question>
      )}
    </>
  );
}
