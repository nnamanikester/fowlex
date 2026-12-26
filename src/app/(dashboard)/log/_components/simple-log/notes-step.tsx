"use client";

import { Field } from "@/components/auth";
import { Question } from "@/components/flow";
import { Textarea } from "@/components/ui/input";

import { type SimpleLogModel } from "./simple-log-actions";

/** A note. */
export function NotesStep({ m }: { m: SimpleLogModel }) {
  const { notes, setNotes, at } = m;
  return (
    <>
      {at === "notes" && (
        <Question title="Anything else to say?" hint="You can leave this empty.">
          <Field id="notes" label="Note">
            {(a11y) => (
              <Textarea
                {...a11y}
                rows={4}
                maxLength={500}
                className="text-lg"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
          </Field>
        </Question>
      )}
    </>
  );
}
