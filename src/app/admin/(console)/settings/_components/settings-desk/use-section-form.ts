"use client";

import * as React from "react";

import { done } from "@/components/kit/notify";
import { asProblem, authRequest } from "@/lib/auth/client";

import { type Overview } from "./helpers";

/** A section's form: its fields, then (once something changes) why and Save, apart from the history. */
export function useSectionForm(saved: Record<string, unknown>, onDirty: (d: boolean) => void) {
  const [values, setValues] = React.useState<Record<string, unknown>>(saved);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const changed = JSON.stringify(values) !== JSON.stringify(saved);
  React.useEffect(() => onDirty(changed), [changed, onDirty]);
  return { values, setValues, reason, setReason, busy, setBusy, problem, setProblem, changed };
}

export function useSave(section: string, form: ReturnType<typeof useSectionForm>, onSaved: (o: Overview) => void) {
  return async () => {
    form.setBusy(true);
    form.setProblem(null);
    try {
      const o = await authRequest<Overview>(`/api/settings/sections/${section}`, "PATCH", {
        values: form.values,
        reason: form.reason,
      });
      form.setReason("");
      done("Saved");
      onSaved(o);
    } catch (e) {
      form.setProblem(asProblem(e));
    } finally {
      form.setBusy(false);
    }
  };
}
