"use client";

import { Question } from "@/components/flow";
import { Field } from "@/components/auth";
import { Textarea } from "@/components/ui/input";

export function NoteStep({
  notes,
  setNotes,
  invalid,
}: {
  notes: string;
  setNotes: (v: string) => void;
  invalid: boolean;
}) {
  return (
    <Question title="What did the vet find or do?" hint="In your own words, so it's there next time.">
      <Field id="health-notes" label="What the vet said">
        {(a11y) => (
          <Textarea
            {...a11y}
            rows={4}
            maxLength={500}
            value={notes}
            aria-invalid={invalid || undefined}
            placeholder="Coccidiosis in house 2. Amprolium in the water for 5 days."
            onChange={(e) => setNotes(e.target.value)}
            className="text-lg"
          />
        )}
      </Field>
    </Question>
  );
}
