"use client";

import { Panel } from "@/components/kit/panel";
import { FEATURE_KEYS, FEATURES } from "@/lib/plans/features";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";

import { type Form } from "./helpers";

/** Which features the plan has: core ones are in every plan. */
export function FeaturesPanel({ form, set }: { form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void }) {
  return (
    <Panel
      label="Features"
      title="Features"
      description={`${counted(FEATURE_KEYS.filter((k) => FEATURES[k].core || form.features.includes(k)).length, "feature")} of ${FEATURE_KEYS.length}. Core ones are in every plan.`}
    >
      <fieldset>
        <legend className="sr-only">Features</legend>
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {FEATURE_KEYS.map((k) => (
            <label
              key={k}
              className={cn(
                "flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm",
                !FEATURES[k].core && "hover:bg-surface-subtle",
              )}
            >
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[rgb(var(--brand))]"
                checked={FEATURES[k].core || form.features.includes(k)}
                disabled={FEATURES[k].core}
                onChange={(e) =>
                  set("features", e.target.checked ? [...form.features, k] : form.features.filter((x) => x !== k))
                }
              />
              <span>
                <span className="block text-fg">{FEATURES[k].label}</span>
                <span className="block text-xs text-fg-muted">
                  {FEATURES[k].core ? "Every plan" : FEATURES[k].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </Panel>
  );
}
