"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, authRequest } from "@/lib/auth/client";
import { FEATURE_KEYS, FEATURES, type FeatureKey, LIMIT_KEYS, LIMITS, type LimitKey } from "@/lib/plans/features";

/** One override, as the console shows it. */
export type OverrideRow = {
  id: string;
  kind: "feature" | "limit";
  key: string;
  on: boolean | null;
  value: number | null;
  reason: string;
  byName: string;
  endsAt: string | null;
  setAt: string;
  ended: boolean;
};

export type FeaturesData = {
  entitlements: {
    plan: { name: string; version: number } | null;
    features: FeatureKey[];
    limits: Record<LimitKey, number | null>;
    everything: boolean;
    /** Paused by Fowlex for every business (Settings → Features): off whatever an override says. */
    paused?: FeatureKey[];
  };
  /** What the plan alone gives, before overrides. */
  planFeatures: FeatureKey[];
  planLimits: Record<LimitKey, number | null>;
  overrides: OverrideRow[];
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
const limitText = (n: number | null) => (n == null ? "Unlimited" : n.toLocaleString("en-NG"));

type Editing = { kind: "feature"; key: FeatureKey } | { kind: "limit"; key: LimitKey };

/**
 * A business's features and limits in the console: what its plan gives, what's been switched for
 * it (by whom, when, why, until when), and, for staff with features.override, a way to switch a
 * feature, set a limit, or take a switch off. Every change asks for a reason and is audited.
 */
export function FeaturesSection({
  path,
  canChange,
  data,
  onChange,
}: {
  /** The business's features route: read, set (POST) and remove (DELETE `/key`). */
  path: string;
  canChange: boolean;
  data: FeaturesData;
  /** After a change: reads the business again. */
  onChange: () => Promise<void>;
}) {
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [removing, setRemoving] = React.useState<OverrideRow | null>(null);
  const base = path;
  const reload = onChange;
  const overrideOf = (key: string) => data.overrides.find((o) => o.key === key && !o.ended) ?? null;
  const switchable = FEATURE_KEYS.filter((k) => !FEATURES[k].core);

  return (
    <Panel
      label="Features and limits"
      title="Features and limits"
      description={
        data.entitlements.plan
          ? `On ${data.entitlements.plan.name} (version ${data.entitlements.plan.version}). Switches here sit on top of the plan.`
          : "No plans exist yet: everything is on."
      }
    >
      <ul className="divide-y divide-line">
        {switchable.map((key) => {
          const o = overrideOf(key);
          const on = data.entitlements.features.includes(key);
          const paused = !!data.entitlements.paused?.includes(key);
          return (
            <Row
              key={key}
              name={FEATURES[key].label}
              state={
                paused ? (
                  <Badge tone="warning">Paused by Fowlex</Badge>
                ) : (
                  <Badge tone={on ? "success" : "neutral"}>
                    {on ? "On" : "Off"}
                    {o ? "" : data.planFeatures.includes(key) ? " · in plan" : ""}
                  </Badge>
                )
              }
              override={o}
              canChange={canChange}
              onChange={() => setEditing({ kind: "feature", key })}
              onRemove={() => setRemoving(o)}
            />
          );
        })}
        {LIMIT_KEYS.map((key) => {
          const o = overrideOf(key);
          return (
            <Row
              key={key}
              name={LIMITS[key].label}
              state={
                <span className="num text-sm font-semibold text-fg">{limitText(data.entitlements.limits[key])}</span>
              }
              override={o}
              canChange={canChange}
              onChange={() => setEditing({ kind: "limit", key })}
              onRemove={() => setRemoving(o)}
            />
          );
        })}
      </ul>
      {data.overrides.some((o) => o.ended) && (
        <p className="border-t border-line px-5 py-3 text-xs text-fg-subtle">
          Ended:{" "}
          {data.overrides
            .filter((o) => o.ended)
            .map((o) => `${labelOf(o.key)} (${when(o.endsAt!)})`)
            .join(", ")}
        </p>
      )}
      {editing && (
        <OverrideDialog
          editing={editing}
          current={overrideOf(editing.key)}
          on={editing.kind === "feature" ? data.entitlements.features.includes(editing.key) : false}
          limit={editing.kind === "limit" ? data.entitlements.limits[editing.key] : null}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            await authRequest(base, "POST", body);
            await reload();
          }}
        />
      )}
      {removing && (
        <ReasonDialog
          title={`Take the switch off ${labelOf(removing.key)}?`}
          description="The business goes back to what its plan says for this."
          confirm="Take it off"
          onClose={() => setRemoving(null)}
          onConfirm={async (reason) => {
            await authRequest(`${base}/${removing.key}`, "DELETE", { reason });
            await reload();
          }}
        />
      )}
    </Panel>
  );
}

const labelOf = (key: string) =>
  key in FEATURES ? FEATURES[key as FeatureKey].label : (LIMITS[key as LimitKey]?.label ?? key);

function Row({
  name,
  state,
  override,
  canChange,
  onChange,
  onRemove,
}: {
  name: string;
  state: React.ReactNode;
  override: OverrideRow | null;
  canChange: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-semibold text-fg">{name}</p>
        {override && (
          <p className="text-xs text-fg-subtle">
            Switched by {override.byName || "Fowlex"} on {when(override.setAt)},{" "}
            {override.endsAt ? `until ${when(override.endsAt)}` : "until changed"}: “{override.reason}”
          </p>
        )}
      </div>
      {state}
      {canChange && (
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" onClick={onChange} aria-label={`Change ${name}`}>
            Change
          </Button>
          {override && (
            <Button size="sm" variant="ghost" onClick={onRemove} aria-label={`Take the switch off ${name}`}>
              Remove
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function OverrideDialog({
  editing,
  current,
  on,
  limit,
  onClose,
  onSave,
}: {
  editing: Editing;
  current: OverrideRow | null;
  on: boolean;
  limit: number | null;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [state, setState] = React.useState<"on" | "off">(on ? "on" : "off");
  const [value, setValue] = React.useState(limit == null ? "" : String(limit));
  const [lasts, setLasts] = React.useState<"changed" | "date">(current?.endsAt ? "date" : "changed");
  const [endsOn, setEndsOn] = React.useState(current?.endsAt?.slice(0, 10) ?? "");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const name = labelOf(editing.key);
  return (
    <Modal open onClose={onClose} title={`${name} for this business`}>
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onSave({
              key: editing.key,
              ...(editing.kind === "feature"
                ? { on: state === "on" }
                : { value: value.trim() === "" ? null : Number(value) }),
              endsAt: lasts === "date" && endsOn ? `${endsOn}T23:59:59+01:00` : null,
              reason,
            });
            onClose();
          } catch (error) {
            setProblem(asProblem(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {problem && !problem.field && <FormAlert title={problem.message} />}
        {editing.kind === "feature" ? (
          <Segmented
            label={name}
            value={state}
            onChange={setState}
            options={[
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
          />
        ) : (
          <Field
            id="override-value"
            label={`${name} allowed`}
            hint="Leave it empty for unlimited."
            error={problem?.field === "value" ? problem.message : null}
          >
            {(a11y) => <Input {...a11y} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />}
          </Field>
        )}
        <div className="space-y-2">
          <Segmented
            label="How long"
            value={lasts}
            onChange={setLasts}
            options={[
              { value: "changed", label: "Until changed" },
              { value: "date", label: "Until a date" },
            ]}
          />
          {lasts === "date" && (
            <Field id="override-ends" label="Ends on" error={problem?.field === "endsAt" ? problem.message : null}>
              {(a11y) => <Input {...a11y} type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />}
            </Field>
          )}
        </div>
        <Field
          id="override-reason"
          label="Why"
          hint="At least 10 characters. It's kept in the audit log."
          error={problem?.field === "reason" ? problem.message : null}
        >
          {(a11y) => <Textarea {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ReasonDialog({
  title,
  description,
  confirm,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirm: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title={title}>
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onConfirm(reason);
            onClose();
          } catch (error) {
            setProblem(asProblem(error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-[15px] leading-6 text-fg-muted">{description}</p>
        <Field id="reason" label="Why" hint="At least 10 characters. It's kept in the audit log." error={problem}>
          {(a11y) => <Textarea {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {confirm}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
