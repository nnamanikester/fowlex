"use client";

import { Field } from "@/components/auth";
import { Choice, Question } from "@/components/flow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { day, n } from "./helpers";
import { type SimpleLogModel } from "./simple-log-actions";
import { StoreCounts } from "./store-counts";

/** Any medicine given, from the store or typed. */
export function MedicineStep({ m }: { m: SimpleLogModel }) {
  const {
    normal,
    sick,
    medAny,
    setMedAny,
    medQty,
    setMedQty,
    medPart,
    setMedPart,
    medOther,
    setMedOther,
    at,
    usable,
    medicines,
    go,
    meatFrom,
  } = m;
  return (
    <>
      {at === "medicine" && (
        <Question
          title="Did the birds get any medicine?"
          hint={
            !normal && sick > 0
              ? `${n(sick)} fell sick. Drugs or vitamins, in the water, the feed or by hand.`
              : "Drugs or vitamins, in the water, the feed or by hand."
          }
        >
          {medAny !== true ? (
            <div className="grid gap-3">
              <Choice
                selected={medAny === false}
                onSelect={() => {
                  setMedAny(false);
                  go(usable.length ? "used" : "weight");
                }}
                title="No"
              />
              <Choice selected={false} onSelect={() => setMedAny(true)} title="Yes" />
            </div>
          ) : (
            <div className="space-y-6">
              <StoreCounts items={medicines} qty={medQty} onQty={setMedQty} part={medPart} onPart={setMedPart} />
              <Field
                id="medOther"
                label={medicines.length ? "Something not in the store?" : "Which medicine?"}
                hint="Its name, as on the packet"
              >
                {(a11y) => (
                  <Input
                    {...a11y}
                    className="text-lg"
                    maxLength={120}
                    value={medOther}
                    onChange={(e) => setMedOther(e.target.value)}
                  />
                )}
              </Field>
              {meatFrom && (
                <p
                  role="status"
                  className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base"
                >
                  No birds sold for meat until after {day(meatFrom)}.
                </p>
              )}
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  setMedAny(false);
                  setMedQty({});
                  setMedPart({});
                  setMedOther("");
                  go(usable.length ? "used" : "weight");
                }}
              >
                They didn&apos;t get any
              </Button>
            </div>
          )}
        </Question>
      )}
    </>
  );
}
