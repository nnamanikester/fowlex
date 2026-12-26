"use client";

import { Plus, Trash2 } from "lucide-react";

import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { Card } from "./card";
import { type Overview, changedBy } from "./helpers";
import { HistoryList } from "./history-list";
import { SaveBar } from "./save-bar";
import { useSave, useSectionForm } from "./use-section-form";

export function BillingSection({
  data,
  onSaved,
  onDirty,
}: {
  data: Overview;
  onSaved: (o: Overview) => void;
  onDirty: (d: boolean) => void;
}) {
  const saved = data.billing.values as { graceDays: number; retryDays: number[]; retentionDays: number };
  const form = useSectionForm(saved as Record<string, unknown>, onDirty);
  const v = form.values as typeof saved;
  const set = (k: keyof typeof saved, value: unknown) => form.setValues({ ...form.values, [k]: value });
  const last = data.billing.lastChanged;
  const err = (f: string) => (form.problem?.field === f ? form.problem.message : null);
  const num = (s: string) => (s === "" ? Number.NaN : Number(s.replace(/\D/g, "")));
  const save = useSave("billing", form, onSaved);
  return (
    <>
      <Card
        title="Billing"
        description="What happens when a renewal is refused, and how long a business's data is kept once it only reads."
      >
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">Retries after a refused renewal</legend>
          <p className="text-xs text-fg-muted">
            Days after the first failure; the card is tried again on each, and the owners emailed.
          </p>
          <ol aria-label="Retries" className="flex flex-wrap items-end gap-2">
            {v.retryDays.map((d, i) => (
              <li key={i} className="flex items-end gap-1">
                <Field id={`retry-${i}`} label={`Try ${i + 2}, day`}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      className="w-20"
                      inputMode="numeric"
                      value={Number.isNaN(d) ? "" : String(d)}
                      onChange={(e) =>
                        set(
                          "retryDays",
                          v.retryDays.map((x, j) => (j === i ? num(e.target.value) : x)),
                        )
                      }
                    />
                  )}
                </Field>
                {v.retryDays.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove try ${i + 2}`}
                    onClick={() =>
                      set(
                        "retryDays",
                        v.retryDays.filter((_, j) => j !== i),
                      )
                    }
                    className="focus-ring mb-2 grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
              </li>
            ))}
            {v.retryDays.length < 4 && (
              <li>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => set("retryDays", [...v.retryDays, Math.min(14, (v.retryDays.at(-1) || 0) + 2)])}
                >
                  <Plus aria-hidden /> Add a try
                </Button>
              </li>
            )}
          </ol>
          <p className="text-xs text-fg-muted">{changedBy(last, "retryDays")}</p>
          {err("retryDays") && <p className="text-sm text-danger-fg">{err("retryDays")}</p>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="set-grace"
            label="Grace days after the last try"
            hint={changedBy(last, "graceDays")}
            error={err("graceDays")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={Number.isNaN(v.graceDays) ? "" : String(v.graceDays)}
                onChange={(e) => set("graceDays", num(e.target.value))}
              />
            )}
          </Field>
          <Field
            id="set-retention"
            label="Days data is kept once it only reads"
            hint={changedBy(last, "retentionDays")}
            error={err("retentionDays")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={Number.isNaN(v.retentionDays) ? "" : String(v.retentionDays)}
                onChange={(e) => set("retentionDays", num(e.target.value))}
              />
            )}
          </Field>
        </div>
        <SaveBar form={form} id="billing" onSave={() => void save()} onDiscard={() => form.setValues(saved)} />
      </Card>
      <HistoryList history={data.billing.history} />
    </>
  );
}
