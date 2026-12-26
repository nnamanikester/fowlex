"use client";

import { Field } from "@/components/auth";
import { Choice, Question } from "@/components/flow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { decimalText } from "@/lib/numbers";

import { type SimpleLogModel } from "./simple-log-actions";

/** A weight, if they weighed. */
export function WeightStep({ m }: { m: SimpleLogModel }) {
  const { weighed, setWeighed, weightKg, setWeightKg, at, tried, go, blocker } = m;
  return (
    <>
      {at === "weight" && (
        <Question title="Did you weigh any birds?" hint="Only if you weighed some. Most days, say No.">
          {weighed !== true ? (
            <div className="grid gap-3">
              <Choice
                selected={weighed === false}
                onSelect={() => {
                  setWeighed(false);
                  go("notes");
                }}
                title="No"
              />
              <Choice selected={false} onSelect={() => setWeighed(true)} title="Yes" />
            </div>
          ) : (
            <Field id="avgWeight" label="Their average weight in kg" hint="Weigh 10 or more, add up and divide.">
              {(a11y) => (
                <Input
                  {...a11y}
                  inputMode="decimal"
                  aria-invalid={(tried && !!blocker.weight) || undefined}
                  className="num h-16 text-center text-3xl font-semibold"
                  placeholder="1.8"
                  value={weightKg}
                  onChange={(e) => setWeightKg(decimalText(e.target.value))}
                />
              )}
            </Field>
          )}
          {weighed === true && (
            <Button
              variant="ghost"
              fullWidth
              className="mt-4"
              onClick={() => {
                setWeighed(false);
                setWeightKg("");
                go("notes");
              }}
            >
              I didn&apos;t weigh any
            </Button>
          )}
        </Question>
      )}
    </>
  );
}
