"use client";

import { Choice, Count, Question } from "@/components/flow";
import { vaccineFor } from "@/lib/health/rules";
import { quantity, type Unit } from "@/lib/inventory/rules";

import { day } from "./helpers";
import { type SimpleLogModel } from "./simple-log-actions";

/** The vaccines due: given or not, and how many vials. */
export function VaccinesStep({ m }: { m: SimpleLogModel }) {
  const { stock, given, setGiven, vials, setVials, at, due, unitOf } = m;
  return (
    <>
      {at === "vaccines" && (
        <Question title="Vaccines that were due" hint="Say whether each was given.">
          <div className="space-y-6">
            {due.map((d) => (
              <fieldset key={d.key} className="min-w-0 space-y-3">
                <legend className="text-lg font-semibold text-fg">
                  {d.vaccine}, due {day(d.dueOn)}. Was it given?
                </legend>
                <div className="grid grid-cols-2 gap-3">
                  <Choice
                    selected={given[d.key] === true}
                    tone="success"
                    onSelect={() => setGiven((g) => ({ ...g, [d.key]: true }))}
                    title="Yes"
                    label={`${d.vaccine}: given`}
                  />
                  <Choice
                    selected={given[d.key] === false}
                    onSelect={() => setGiven((g) => ({ ...g, [d.key]: false }))}
                    title="No"
                    label={`${d.vaccine}: not given`}
                  />
                </div>
                {given[d.key] && (
                  <Count
                    id={`vials-${d.key}`}
                    label={`How many ${unitOf(d)}s of ${d.vaccine}?`}
                    unit={unitOf(d)}
                    hint={(() => {
                      const item = vaccineFor(stock, d);
                      return item ? `${quantity(item.onHand, item.unit as Unit)} in the store` : "None in the store";
                    })()}
                    value={vials[d.key] ?? 1}
                    onChange={(v) => setVials((x) => ({ ...x, [d.key]: Math.max(1, v) }))}
                  />
                )}
              </fieldset>
            ))}
          </div>
        </Question>
      )}
    </>
  );
}
