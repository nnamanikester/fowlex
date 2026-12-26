"use client";

import { Field } from "@/components/auth";
import { Count, Question } from "@/components/flow";
import { BagLevel } from "@/components/ui/bag-level";
import { bagWords } from "@/lib/logs/rules";

import { type SimpleLogModel } from "./simple-log-actions";

/** The feed: bags opened and how full the open bag is. */
export function FeedStep({ m }: { m: SimpleLogModel }) {
  const {
    opened,
    setOpened,
    startLevel,
    setStartLevel,
    level,
    setLevel,
    at,
    tried,
    before,
    feed,
    bagKg,
    used,
    errors,
    when,
  } = m;
  return (
    <>
      {at === "feed" && (
        <Question title="Feed" hint={feed ? `${feed.name}, ${bagKg} kg a bag` : `${bagKg} kg a bag`}>
          <div className="space-y-8">
            <Count id="feedBags" label={`New bags opened ${when}`} unit="Bag" value={opened} onChange={setOpened} />
            {before === null && (
              <Field id="bagLeftBefore" label="How full was the open bag when you started?">
                {(a11y) => (
                  <BagLevel
                    id={a11y.id}
                    label="How full was the open bag when you started?"
                    value={startLevel}
                    onChange={setStartLevel}
                    invalid={tried && startLevel === null}
                    describedBy={a11y["aria-describedby"]}
                  />
                )}
              </Field>
            )}
            <Field id="bagLeft" label="How much is left in the open bag now?">
              {(a11y) => (
                <BagLevel
                  id={a11y.id}
                  label="How much is left in the open bag now?"
                  value={level}
                  onChange={setLevel}
                  invalid={tried && (level === null || !!errors.bagLeft)}
                  describedBy={a11y["aria-describedby"]}
                />
              )}
            </Field>
            {used !== null && used >= 0 && (
              <p className="text-center text-lg font-semibold text-fg" aria-live="polite">
                Eaten: {bagWords(used)}
              </p>
            )}
          </div>
        </Question>
      )}
    </>
  );
}
