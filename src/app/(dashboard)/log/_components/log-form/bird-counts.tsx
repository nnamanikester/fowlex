"use client";

import { Field } from "@/components/auth";
import { Stepper } from "@/components/ui/stepper";

import { type LogFormModel } from "./log-form-actions";

/** The deaths, sick birds and culls (and, for breeders, the cocks that died). */
export function BirdCounts({ m }: { m: LogFormModel }) {
  const { batch, over, values, show, set } = m;
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field id="deaths" label={`Deaths${over}`} error={show("deaths")}>
          {(a11y) => (
            <Stepper
              id={a11y.id}
              label="Death"
              value={values.deaths}
              onChange={(n) => set("deaths", n)}
              invalid={a11y["aria-invalid"]}
              describedBy={a11y["aria-describedby"]}
            />
          )}
        </Field>
        <Field id="sick" label={`Fell sick${over}`} error={show("sick")} hint="Still alive">
          {(a11y) => (
            <Stepper
              id={a11y.id}
              label="Sick bird"
              value={values.sick}
              onChange={(n) => set("sick", n)}
              invalid={a11y["aria-invalid"]}
              describedBy={a11y["aria-describedby"]}
            />
          )}
        </Field>
        <Field id="culls" label={`Culls${over}`} error={show("culls")} hint="Removed sick or weak">
          {(a11y) => (
            <Stepper
              id={a11y.id}
              label="Cull"
              value={values.culls}
              onChange={(n) => set("culls", n)}
              invalid={a11y["aria-invalid"]}
              describedBy={a11y["aria-describedby"]}
            />
          )}
        </Field>
      </div>

      {batch?.breeder && (
        <Field
          id="cockDeaths"
          label={`Cocks died${over}`}
          error={show("cockDeaths")}
          hint={`${batch.liveCocks.toLocaleString("en-NG")} cocks with the hens. Deaths above are hens.`}
        >
          {(a11y) => (
            <Stepper
              id={a11y.id}
              label="Cock death"
              value={values.cockDeaths}
              onChange={(n) => set("cockDeaths", n)}
              invalid={a11y["aria-invalid"]}
              describedBy={a11y["aria-describedby"]}
            />
          )}
        </Field>
      )}
    </>
  );
}
