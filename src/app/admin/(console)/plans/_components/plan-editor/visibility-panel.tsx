"use client";

import { Panel } from "@/components/kit/panel";
import { ToggleSwitch } from "@/components/ui/toggle-switch";

import { type Form } from "./helpers";

/** Offered at sign-up, and the default plan. */
export function VisibilityPanel({ form, set }: { form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void }) {
  return (
    <Panel label="Visibility" title="Visibility">
      <div className="space-y-4 text-sm">
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-fg">Offered at sign-up and on the billing page</span>
            <span className="block text-xs text-fg-muted">Hidden plans are given by Fowlex, like Enterprise.</span>
          </span>
          <ToggleSwitch checked={form.public} onChange={(v) => set("public", v)} ariaLabel="Offered at sign-up" />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-fg">The default plan</span>
            <span className="block text-xs text-fg-muted">New businesses get it when nobody chooses one.</span>
          </span>
          <ToggleSwitch checked={form.isDefault} onChange={(v) => set("isDefault", v)} ariaLabel="The default plan" />
        </label>
      </div>
    </Panel>
  );
}
