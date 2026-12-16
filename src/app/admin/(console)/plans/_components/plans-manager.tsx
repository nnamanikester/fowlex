"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus } from "lucide-react";
import { counted } from "@/lib/words";

import { Field, FormAlert } from "@/components/auth";
import { PageHeader, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatNaira, nairaToKobo } from "@/lib/money";
import { FEATURE_KEYS, FEATURES, type FeatureKey, type Limits } from "@/lib/plans/features";

/** One plan's current version, as the console lists it. */
export type PlanRow = {
  id: string;
  key: string;
  version: number;
  name: string;
  description: string;
  monthlyKobo: number;
  yearlyKobo: number;
  yearlySavingPercent: number;
  farmsIncluded: number | null;
  extraFarmKobo: number | null;
  limits: Limits;
  features: FeatureKey[];
  trial: { on: boolean; days: number; cardNeeded: boolean };
  public: boolean;
  sortOrder: number;
  isDefault: boolean;
  businesses: number;
};

type Preview = { newVersion: boolean; businesses: { id: string; name: string; version: number }[] };
type Move = "now" | "renewal" | "never";

const limitText = (n: number | null) => (n == null ? "Unlimited" : n.toLocaleString("en-NG"));
const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

/**
 * The plans businesses choose from: each one's current version, in the order they're shown, with
 * its prices, limits, features and trial. Staff with plans.edit add, edit, hide or show and reorder
 * them; every change asks why and is audited. Saving a change to a plan businesses are on first
 * shows who is affected, and asks whether they move now, at their next renewal, or never.
 */
export function PlansManager({ canEdit }: { canEdit: boolean }) {
  const [plans, setPlans] = React.useState<PlanRow[] | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [editing, setEditing] = React.useState<PlanRow | "new" | null>(null);
  const [asking, setAsking] = React.useState<{
    title: string;
    confirm: string;
    send: (reason: string) => Promise<void>;
  } | null>(null);

  const load = React.useCallback(async () => {
    try {
      setPlans((await authRequest<{ plans: PlanRow[] }>("/api/plans", "GET")).plans);
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, []);
  React.useEffect(() => {
    let live = true;
    authRequest<{ plans: PlanRow[] }>("/api/plans", "GET")
      .then((r) => live && setPlans(r.plans))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  const move = (plan: PlanRow, by: -1 | 1) => {
    const keys = plans!.map((p) => p.key);
    const at = keys.indexOf(plan.key);
    [keys[at], keys[at + by]] = [keys[at + by], keys[at]];
    setAsking({
      title: `Move ${plan.name} ${by < 0 ? "up" : "down"}?`,
      confirm: "Move it",
      send: async (reason) => {
        await authRequest("/api/plans/order", "POST", { keys, reason });
        await load();
      },
    });
  };
  const toggle = (plan: PlanRow) =>
    setAsking({
      title: plan.public ? `Hide ${plan.name}?` : `Show ${plan.name}?`,
      confirm: plan.public ? "Hide it" : "Show it",
      send: async (reason) => {
        await authRequest(`/api/plans/${plan.key}/shown`, "POST", { public: !plan.public, reason });
        await load();
      },
    });

  return (
    <>
      <PageHeader
        title="Plans"
        description="What businesses choose from: prices, farms, limits, features and trials. Every change is in the audit log."
        actions={
          canEdit && (
            <Button onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden /> Add a plan
            </Button>
          )
        }
      />
      {failure && <FormAlert title={failure.message} className="mb-4" />}
      {!plans && !failure && <p className="text-sm text-fg-muted">Loading the plans…</p>}
      <div className="space-y-4">
        {plans?.map((plan, i) => (
          <Panel
            key={plan.key}
            label={plan.name}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {plan.name}
                <span className="font-mono text-xs font-normal text-fg-subtle">v{plan.version}</span>
                {plan.isDefault && <Badge tone="info">Default</Badge>}
                {!plan.public && <Badge>Hidden</Badge>}
              </span>
            }
            description={plan.description}
            actions={
              canEdit && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Move ${plan.name} up`}
                    disabled={i === 0}
                    onClick={() => move(plan, -1)}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Move ${plan.name} down`}
                    disabled={i === plans.length - 1}
                    onClick={() => move(plan, 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={plan.public ? `Hide ${plan.name}` : `Show ${plan.name}`}
                    onClick={() => toggle(plan)}
                  >
                    {plan.public ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Edit ${plan.name}`}
                    onClick={() => setEditing(plan)}
                  >
                    <Pencil className="size-4" aria-hidden /> Edit
                  </Button>
                </>
              )
            }
          >
            <dl className="grid gap-4 px-5 py-4 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-fg-subtle">Price</dt>
                <dd className="num font-semibold text-fg">
                  {plan.monthlyKobo ? `${money(plan.monthlyKobo)} a month` : "By deal"}
                </dd>
                {plan.monthlyKobo > 0 && (
                  <dd className="num text-xs text-fg-muted">
                    {money(plan.yearlyKobo)} a year
                    {plan.yearlySavingPercent ? ` (saves ${plan.yearlySavingPercent}%)` : ""}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">Farms</dt>
                <dd className="num font-semibold text-fg">{limitText(plan.farmsIncluded)}</dd>
                <dd className="text-xs text-fg-muted">
                  {plan.extraFarmKobo == null ? "No extra farms" : `${money(plan.extraFarmKobo)} each extra`}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">Limits</dt>
                <dd className="text-fg">
                  Team {limitText(plan.limits.team)} · Houses {limitText(plan.limits.houses)} · Batches{" "}
                  {limitText(plan.limits.active_batches)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">Trial</dt>
                <dd className="text-fg">
                  {plan.trial.on
                    ? `${counted(plan.trial.days, "day")}, ${plan.trial.cardNeeded ? "card needed" : "no card"}`
                    : "None"}
                </dd>
                <dd className="text-xs text-fg-muted">
                  {plan.businesses.toLocaleString("en-NG")} {plan.businesses === 1 ? "business" : "businesses"} on it
                </dd>
              </div>
            </dl>
            <p className="border-t border-line px-5 py-3 text-xs text-fg-muted">
              {plan.features.map((k) => FEATURES[k].label).join(" · ")}
            </p>
          </Panel>
        ))}
      </div>

      {editing && (
        <PlanEditor
          plan={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
      {asking && <ReasonModal {...asking} onClose={() => setAsking(null)} />}
    </>
  );
}

function ReasonModal({
  title,
  confirm,
  send,
  onClose,
}: {
  title: string;
  confirm: string;
  send: (reason: string) => Promise<void>;
  onClose: () => void;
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
            await send(reason);
            onClose();
          } catch (error) {
            setProblem(asProblem(error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="plan-reason" label="Why" hint="At least 10 characters. It's kept in the audit log." error={problem}>
          {(a11y) => <Textarea {...a11y} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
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

const nairaText = (kobo: number | null) => (kobo == null ? "" : String(kobo / 100));
const countText = (n: number | null) => (n == null ? "" : String(n));
const count = (text: string) => (text.trim() === "" ? null : Number(text));
const kobo = (text: string) => (text.trim() === "" ? null : (nairaToKobo(text) ?? Number.NaN));

/** Adds a plan, or edits one: the form, then (for a plan businesses are on) who it affects. */
function PlanEditor({
  plan,
  onClose,
  onSaved,
}: {
  plan: PlanRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = React.useState(plan?.name ?? "");
  const [description, setDescription] = React.useState(plan?.description ?? "");
  const [monthly, setMonthly] = React.useState(nairaText(plan?.monthlyKobo ?? null));
  const [yearly, setYearly] = React.useState(nairaText(plan?.yearlyKobo ?? null));
  const [farms, setFarms] = React.useState(countText(plan ? plan.farmsIncluded : 1));
  const [extraFarm, setExtraFarm] = React.useState(nairaText(plan?.extraFarmKobo ?? null));
  const [team, setTeam] = React.useState(countText(plan?.limits.team ?? null));
  const [houses, setHouses] = React.useState(countText(plan?.limits.houses ?? null));
  const [batches, setBatches] = React.useState(countText(plan?.limits.active_batches ?? null));
  const [features, setFeatures] = React.useState<FeatureKey[]>(plan?.features ?? []);
  const [trialOn, setTrialOn] = React.useState(plan?.trial.on ?? false);
  const [trialDays, setTrialDays] = React.useState(String(plan?.trial.days || 14));
  const [card, setCard] = React.useState(plan?.trial.cardNeeded ?? false);
  const [isDefault, setIsDefault] = React.useState(plan?.isDefault ?? false);
  const [reason, setReason] = React.useState("");
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [moveTo, setMoveTo] = React.useState<Move>("renewal");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<AuthError | null>(null);

  const body = () => ({
    name,
    description,
    monthlyKobo: kobo(monthly) ?? 0,
    yearlyKobo: kobo(yearly) ?? 0,
    farmsIncluded: count(farms),
    extraFarmKobo: kobo(extraFarm),
    limits: { team: count(team), houses: count(houses), active_batches: count(batches) },
    features,
    trial: { on: trialOn, days: trialOn ? Number(trialDays) : 0, cardNeeded: trialOn && card },
    public: plan?.public ?? true,
    sortOrder: plan?.sortOrder ?? 99,
    isDefault,
  });
  const errorFor = (field: string) => (problem?.field === field ? problem.message : null);

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (!plan) await authRequest("/api/plans", "POST", { plan: body(), reason });
      else if (!preview) {
        // First, who it affects: a change businesses are on is shown before it's saved.
        const seen = await authRequest<Preview>(`/api/plans/${plan.key}/preview`, "POST", { plan: body() });
        if (seen.businesses.length) {
          setPreview(seen);
          return;
        }
        await authRequest(`/api/plans/${plan.key}`, "PATCH", { plan: body(), reason, move: "never" });
      } else
        await authRequest(`/api/plans/${plan.key}`, "PATCH", {
          plan: body(),
          reason,
          move: preview.newVersion ? moveTo : "never",
        });
      await onSaved();
    } catch (error) {
      setPreview(null);
      setProblem(asProblem(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={plan ? `Edit ${plan.name}` : "Add a plan"}>
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {problem && !problem.field && <FormAlert title={problem.message} />}
        {preview ? (
          <section aria-label="Who this affects" className="space-y-4">
            <p className="text-[15px] leading-6 text-fg-muted">
              {preview.businesses.length.toLocaleString("en-NG")}{" "}
              {preview.businesses.length === 1 ? "business is" : "businesses are"} on {plan!.name}.{" "}
              {preview.newVersion
                ? "This changes what they pay or get, so it's saved as a new version. New businesses get it; when do these move to it?"
                : "This doesn't change what they pay or get, so they see it at once."}
            </p>
            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg bg-surface-subtle p-3 text-sm">
              {preview.businesses.map((b) => (
                <li key={b.id} className="flex justify-between gap-3">
                  <span className="truncate text-fg">{b.name}</span>
                  <span className="font-mono text-xs text-fg-subtle">v{b.version}</span>
                </li>
              ))}
            </ul>
            {preview.newVersion && (
              <Segmented
                label="When they move"
                value={moveTo}
                onChange={setMoveTo}
                options={[
                  { value: "now", label: "Now" },
                  { value: "renewal", label: "At renewal" },
                  { value: "never", label: "Never" },
                ]}
              />
            )}
          </section>
        ) : (
          <>
            <Field id="plan-name" label="Name" error={errorFor("name")}>
              {(a11y) => <Input {...a11y} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Field id="plan-description" label="Description" error={errorFor("description")}>
              {(a11y) => <Input {...a11y} value={description} onChange={(e) => setDescription(e.target.value)} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="plan-monthly" label="Monthly price (₦)" error={errorFor("monthlyKobo")}>
                {(a11y) => (
                  <Input {...a11y} inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
                )}
              </Field>
              <Field id="plan-yearly" label="Yearly price (₦)" error={errorFor("yearlyKobo")}>
                {(a11y) => (
                  <Input {...a11y} inputMode="decimal" value={yearly} onChange={(e) => setYearly(e.target.value)} />
                )}
              </Field>
              <Field
                id="plan-farms"
                label="Farms included"
                hint="Empty for unlimited."
                error={errorFor("farmsIncluded")}
              >
                {(a11y) => (
                  <Input {...a11y} inputMode="numeric" value={farms} onChange={(e) => setFarms(e.target.value)} />
                )}
              </Field>
              <Field
                id="plan-extra"
                label="Each extra farm (₦)"
                hint="Empty: no extra farms."
                error={errorFor("extraFarmKobo")}
              >
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    value={extraFarm}
                    onChange={(e) => setExtraFarm(e.target.value)}
                  />
                )}
              </Field>
              <Field id="plan-team" label="Team" hint="Empty for unlimited." error={errorFor("limits.team")}>
                {(a11y) => (
                  <Input {...a11y} inputMode="numeric" value={team} onChange={(e) => setTeam(e.target.value)} />
                )}
              </Field>
              <Field id="plan-houses" label="Houses" hint="Empty for unlimited." error={errorFor("limits.houses")}>
                {(a11y) => (
                  <Input {...a11y} inputMode="numeric" value={houses} onChange={(e) => setHouses(e.target.value)} />
                )}
              </Field>
              <Field
                id="plan-batches"
                label="Active batches"
                hint="Empty for unlimited."
                error={errorFor("limits.active_batches")}
              >
                {(a11y) => (
                  <Input {...a11y} inputMode="numeric" value={batches} onChange={(e) => setBatches(e.target.value)} />
                )}
              </Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-fg">Features</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {FEATURE_KEYS.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      className="size-4 accent-[rgb(var(--brand))]"
                      checked={FEATURES[k].core || features.includes(k)}
                      disabled={FEATURES[k].core}
                      onChange={(e) => setFeatures((f) => (e.target.checked ? [...f, k] : f.filter((x) => x !== k)))}
                    />
                    {FEATURES[k].label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-fg">Trial</legend>
              <label className="flex items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={trialOn}
                  onChange={(e) => setTrialOn(e.target.checked)}
                />
                Offer a free trial
              </label>
              {trialOn && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="plan-trial-days" label="Days" error={errorFor("trial.days")}>
                    {(a11y) => (
                      <Input
                        {...a11y}
                        inputMode="numeric"
                        value={trialDays}
                        onChange={(e) => setTrialDays(e.target.value)}
                      />
                    )}
                  </Field>
                  <label className="flex items-center gap-2 self-end pb-3 text-sm text-fg">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={card}
                      onChange={(e) => setCard(e.target.checked)}
                    />
                    Card needed to start
                  </label>
                </div>
              )}
            </fieldset>
            <label className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                className="size-4"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              New businesses get this plan
            </label>
            <Field
              id="plan-why"
              label="Why"
              hint="At least 10 characters. It's kept in the audit log."
              error={errorFor("reason")}
            >
              {(a11y) => <Textarea {...a11y} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={preview ? () => setPreview(null) : onClose}>
            {preview ? "Back" : "Cancel"}
          </Button>
          <Button type="submit" loading={busy}>
            {plan ? "Save plan" : "Add plan"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
