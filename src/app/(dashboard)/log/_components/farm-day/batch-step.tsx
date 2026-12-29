"use client";

import { Count, MoreDetail, Question } from "@/components/flow";
import { FileDrop } from "@/components/ui/file-drop";
import { Field } from "@/components/auth";
import { Textarea } from "@/components/ui/input";
import { SIGN_WORDS, SIGNS } from "@/lib/logs/farm-day/rules";
import { counted } from "@/lib/words";
import { cn } from "@/lib/utils";

import { answerOf, type DayBatch } from "./plan";
import { type FarmDayModel } from "./use-farm-day";

/** One batch that isn't alright: how many died, any culled, what you see, and a photo or a note. */
export function BatchStep({ m, batch }: { m: FarmDayModel; batch: DayBatch }) {
  const x = answerOf(m.answers, batch.id);
  const set = (change: Parameters<FarmDayModel["setBatch"]>[1]) => m.setBatch(batch.id, change);
  const invalid = m.tried && !!m.problem;
  return (
    <Question
      title={`What's wrong in ${batch.code}?`}
      hint={`${batch.houseName} · ${counted(batch.liveBirds, "bird")}`}
    >
      <div className="space-y-6">
        <Count
          id={`deaths-${batch.id}`}
          label="How many died?"
          unit="Death"
          value={x.deaths}
          onChange={(deaths) => set({ deaths })}
          invalid={invalid}
        />
        {batch.breeder && (
          <Count
            id={`cocks-${batch.id}`}
            label="Any cocks died?"
            hint="Those above are hens."
            unit="Cock"
            value={x.cockDeaths}
            onChange={(cockDeaths) => set({ cockDeaths })}
            invalid={invalid}
          />
        )}
        <Count
          id={`culls-${batch.id}`}
          label="Any culled (taken out sick or weak)?"
          unit="Cull"
          value={x.culls}
          onChange={(culls) => set({ culls })}
          invalid={invalid}
        />
        <fieldset className="space-y-3">
          <legend className="text-base font-semibold text-fg">What do you see?</legend>
          <div className="flex flex-wrap gap-2">
            {SIGNS.map((s) => {
              const on = x.signs.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set({
                      signs: on ? x.signs.filter((v) => v !== s) : SIGNS.filter((v) => v === s || x.signs.includes(v)),
                    })
                  }
                  className={cn(
                    "focus-ring min-h-12 rounded-xl border-2 px-4 text-base font-semibold transition-colors",
                    on
                      ? "border-brand bg-brand-subtle text-brand-fg"
                      : "border-line bg-surface text-fg hover:border-line-strong",
                  )}
                >
                  {SIGN_WORDS[s]}
                </button>
              );
            })}
          </div>
        </fieldset>
        <MoreDetail label={x.notes || x.photo || x.saved ? "Photo and note" : "Add a photo or a note"}>
          <FileDrop
            files={x.photo ? [x.photo] : []}
            onChange={(files) => set({ photo: files[0] ?? null, ...(files.length ? {} : { saved: null }) })}
            label={x.saved && !x.photo ? "Photo kept. Take another to change it" : "Take a photo"}
            hint="A photo of what you see, up to 10 MB"
            accept="image/*"
            multiple={false}
          />
          <Field id={`notes-${batch.id}`} label="Note">
            {(a11y) => (
              <Textarea
                {...a11y}
                rows={3}
                maxLength={500}
                className="text-lg"
                value={x.notes}
                onChange={(e) => set({ notes: e.target.value })}
              />
            )}
          </Field>
        </MoreDetail>
      </div>
    </Question>
  );
}
