"use client";

import { Field, FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { useSectionForm } from "./use-section-form";

export function SaveBar({
  form,
  id,
  onSave,
  onDiscard,
}: {
  form: ReturnType<typeof useSectionForm>;
  id: string;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (!form.changed) return null;
  return (
    <div className="space-y-3 rounded-xl border border-brand-line bg-brand-subtle/50 p-4">
      <p className="text-sm font-semibold text-fg-heading">Changes not saved</p>
      <Field
        id={`${id}-reason`}
        label="Why"
        hint="Kept in the audit log with your name."
        error={form.problem?.field === "reason" ? form.problem.message : null}
      >
        {(a11y) => <Input {...a11y} value={form.reason} onChange={(e) => form.setReason(e.target.value)} />}
      </Field>
      {form.problem && !form.problem.field && <FormAlert title={form.problem.message} />}
      <div className="flex flex-wrap gap-3">
        <Button loading={form.busy} onClick={onSave}>
          Save
        </Button>
        <Button variant="ghost" onClick={onDiscard}>
          Discard changes
        </Button>
      </div>
    </div>
  );
}
