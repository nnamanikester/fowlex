"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { done } from "@/components/kit/notify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, authRequest } from "@/lib/auth/client";
import { PAUSED_MESSAGE } from "@/lib/plans/switches";

import { Card } from "./card";
import { type FeatureRow, type Overview, changedBy } from "./helpers";
import { HistoryList } from "./history-list";
import { SaveBar } from "./save-bar";
import { useSave, useSectionForm } from "./use-section-form";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;
const listed = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** How far a switch reaches: "On Growth and Pro: 12 businesses", or every business. */
function reachOf(r: FeatureRow) {
  const n = plural(r.businesses, "business", "businesses");
  if (r.group === "platform") return `Every business: ${n}`;
  if (r.everyone) return `No plans yet, so every business has it: ${n}`;
  if (!r.plans.length) return "In no plan yet";
  return `On ${listed(r.plans)}: ${n}`;
}

/** Who a pause reaches, as the confirm says it: "12 businesses on Growth and Pro". */
function whoOf(r: FeatureRow) {
  const n = plural(r.businesses, "business", "businesses");
  if (r.group === "platform" || r.everyone) return `Every business (${n})`;
  if (!r.plans.length) return "No business has it in its plan now; any that gets it";
  return `${n} on ${listed(r.plans)}`;
}

/**
 * Features: Fowlex-wide switches above every plan, in plans first, then Fowlex-wide. Turning one
 * off asks first, saying what businesses will see, with why, and saves at once; turning one back
 * on is a change like any other section's, saved with why.
 */
export function FeaturesSection({
  data,
  onSaved,
  onDirty,
}: {
  data: Overview;
  onSaved: (o: Overview) => void;
  onDirty: (d: boolean) => void;
}) {
  const saved = data.features.values;
  const form = useSectionForm(saved, onDirty);
  const [asking, setAsking] = React.useState<FeatureRow | null>(null);
  const [why, setWhy] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const v = form.values as Record<string, boolean>;
  const last = data.features.lastChanged;
  const save = useSave("features", form, onSaved);
  // A pause being asked about, with why typed, is a change not saved too.
  React.useEffect(() => onDirty(form.changed || !!asking), [form.changed, asking, onDirty]);

  const flip = (r: FeatureRow, on: boolean) => {
    // Pausing something that's on for businesses now asks first; anything else is a change to save.
    if (!on && saved[r.key]) {
      setWhy("");
      setProblem(null);
      setAsking(r);
    } else form.setValues({ ...v, [r.key]: on });
  };

  const pause = async () => {
    const r = asking!;
    if (why.trim().length < 10) {
      setProblem({ message: "Say why, in at least 10 characters.", field: "reason" });
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const o = await authRequest<Overview>("/api/settings/sections/features", "PATCH", {
        values: { [r.key]: false },
        reason: why,
      });
      form.setValues({ ...v, [r.key]: false });
      setAsking(null);
      done(`${r.label} paused for every business`);
      onSaved(o);
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const group = (g: FeatureRow["group"], title: string, description: string) => (
    <section aria-label={title} className="space-y-2">
      <div>
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">{title}</h3>
        <p className="text-sm text-fg-muted">{description}</p>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {data.features.rows
          .filter((r) => r.group === g)
          .map((r) => {
            const on = v[r.key] !== false;
            return (
              <li key={r.key} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                <div className="pt-0.5">
                  <ToggleSwitch
                    checked={on}
                    onChange={(next) => flip(r, next)}
                    ariaLabel={`${r.label} for every business`}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                    {r.label}
                    {!on && <Badge tone="warning">Paused</Badge>}
                    {on !== (saved[r.key] !== false) && <Badge>Not saved</Badge>}
                  </p>
                  <p className="text-sm text-fg-muted">Off: {r.off}</p>
                  <p className="text-xs text-fg-subtle">
                    {reachOf(r)} · {changedBy(last, r.key)}
                  </p>
                </div>
              </li>
            );
          })}
      </ul>
    </section>
  );

  return (
    <>
      <Card
        title="Features"
        description="Pause a feature for every business at once, whatever its plan: during an outage, a Paystack problem or a staged launch. Plans still decide who has it once it's back on."
      >
        {group("plans", "In plans", "What plans include. Paused, nobody has it, whatever their plan says.")}
        {group("platform", "Fowlex-wide", "Parts of Fowlex no plan sells, on or off for everyone.")}
        <SaveBar form={form} id="features" onSave={() => void save()} onDiscard={() => form.setValues(saved)} />
      </Card>
      <HistoryList history={data.features.history} />

      <Modal open={!!asking} onClose={() => !busy && setAsking(null)} title={asking ? `Pause ${asking.label}?` : ""}>
        {asking && (
          <div className="space-y-4">
            <p className="text-sm text-fg">
              {whoOf(asking)} will see <span className="font-semibold">&ldquo;Paused by Fowlex for now&rdquo;</span>{" "}
              where {asking.label} was, whatever their plan, and anything that uses it answers &ldquo;
              {PAUSED_MESSAGE}&rdquo;
            </p>
            <div className="rounded-xl border border-line bg-surface-subtle p-3 text-sm">
              <p className="font-semibold text-fg">What turning it off does</p>
              <p className="mt-1 text-fg-muted">{asking.off}</p>
            </div>
            <p className="text-sm text-fg-muted">
              Nothing is deleted. Switching it back on brings it back as it was, and no plan offers it while it&rsquo;s
              paused.
            </p>
            <Field
              id="pause-reason"
              label="Why"
              hint="At least 10 characters. Kept in the audit log with your name."
              error={problem?.field === "reason" ? problem.message : null}
            >
              {(a11y) => <Input {...a11y} value={why} onChange={(e) => setWhy(e.target.value)} />}
            </Field>
            {problem && !problem.field && <FormAlert title={problem.message} />}
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="secondary" disabled={busy} onClick={() => setAsking(null)}>
                Keep it on
              </Button>
              <Button variant="danger" loading={busy} onClick={() => void pause()}>
                Pause for every business
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
