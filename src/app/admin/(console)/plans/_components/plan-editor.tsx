"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { PageHeader } from "@/components/kit/page-header";
import { Panel } from "@/components/kit/panel";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { nairaToKobo } from "@/lib/money";
import { FEATURE_KEYS, FEATURES, type FeatureKey } from "@/lib/plans/features";
import type { PlanView } from "@/lib/plans/service";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";
import { useCrumb } from "../../../_components/crumb";

import { naira } from "./plan-words";
import { farmCases, PricePreview } from "./price-preview";
import { diffVersions } from "./version-diff";

type Vat = { vatOn: boolean; vatRate: number };
type Move = "now" | "renewal" | "never";
export type Preview = {
  newVersion: boolean;
  changesTerms: boolean;
  monthlyChangeKobo: number;
  businesses: {
    id: string;
    name: string;
    version: number;
    status: string;
    interval: string | null;
    farms: number | null;
    hasDeal: boolean;
    nowKobo: number | null;
    afterKobo: number | null;
  }[];
};

const nairaText = (kobo: number | null) => (kobo == null ? "" : String(kobo / 100));
const countText = (n: number | null) => (n == null ? "" : String(n));
const count = (text: string) => (text.trim() === "" ? null : Number(text));
const kobo = (text: string) => (text.trim() === "" ? null : (nairaToKobo(text) ?? Number.NaN));
const SECTIONS = [
  { id: "basics", label: "Basics" },
  { id: "pricing", label: "Pricing" },
  { id: "limits", label: "Farms and limits" },
  { id: "features", label: "Features" },
  { id: "trial", label: "Trial" },
  { id: "visibility", label: "Visibility" },
];

/** The form's values, as text where people type numbers. */
function formOf(p: PlanView | null) {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    monthly: nairaText(p?.monthlyKobo ?? null),
    yearly: nairaText(p?.yearlyKobo ?? null),
    farms: countText(p ? p.farmsIncluded : 1),
    extraFarm: nairaText(p?.extraFarmKobo ?? null),
    team: countText(p?.limits.team ?? null),
    houses: countText(p?.limits.houses ?? null),
    batches: countText(p?.limits.active_batches ?? null),
    features: (p?.features ?? []) as FeatureKey[],
    trialOn: p?.trial.on ?? false,
    trialDays: String(p?.trial.days || 14),
    card: p?.trial.cardNeeded ?? false,
    public: p?.public ?? true,
    isDefault: p?.isDefault ?? false,
  };
}
type Form = ReturnType<typeof formOf>;

function bodyOf(f: Form, p: PlanView | null) {
  return {
    name: f.name,
    description: f.description,
    monthlyKobo: kobo(f.monthly) ?? 0,
    yearlyKobo: kobo(f.yearly) ?? 0,
    farmsIncluded: count(f.farms),
    extraFarmKobo: kobo(f.extraFarm),
    limits: { team: count(f.team), houses: count(f.houses), active_batches: count(f.batches) },
    features: f.features,
    trial: { on: f.trialOn, days: f.trialOn ? Number(f.trialDays) : 0, cardNeeded: f.trialOn && f.card },
    public: f.public,
    sortOrder: p?.sortOrder ?? 99,
    isDefault: f.isDefault,
  };
}

/**
 * The plan editor (the plans redo): a page of sections (basics, pricing with a live preview worked
 * out by priceOf, farms and limits, features, trial, visibility), what's changed so far, and Save.
 * Saving a change to a plan businesses are on first shows each of them with what they pay now and
 * would pay, and asks whether they move now, at renewal or never; every save asks why.
 */
export function PlanEditor({ planKey }: { planKey: string | null }) {
  const router = useRouter();
  const [plan, setPlan] = React.useState<PlanView | null>(null);
  const [vat, setVat] = React.useState<Vat | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [form, setForm] = React.useState<Form>(formOf(null));
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [problem, setProblem] = React.useState<AuthError | null>(null);
  const [move, setMove] = React.useState<Move>("renewal");

  React.useEffect(() => {
    let live = true;
    const load = planKey
      ? authRequest<{ plan: PlanView; vat: Vat }>(`/api/plans/${planKey}`, "GET").then((d) => ({
          plan: d.plan,
          vat: d.vat,
        }))
      : authRequest<{ vat: Vat }>("/api/plans", "GET").then((d) => ({ plan: null, vat: d.vat }));
    load
      .then((d) => {
        if (!live) return;
        setPlan(d.plan);
        setVat(d.vat);
        setForm(formOf(d.plan));
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [planKey]);

  useCrumb(plan ? `Edit ${plan.name}` : "Add a plan");
  const body = bodyOf(form, plan);
  const original = React.useMemo(() => bodyOf(formOf(plan), plan), [plan]);
  const dirty = JSON.stringify(body) !== JSON.stringify(original);
  // Leaving with changes unsaved asks first.
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const back = (
    <Link
      href={planKey ? `/plans/${planKey}` : "/plans"}
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-fg hover:underline"
    >
      <ArrowLeft className="size-4" aria-hidden /> {plan ? plan.name : "Plans"}
    </Link>
  );
  if (failure)
    return (
      <div className="space-y-4">
        {back}
        <FormAlert title={failure.message} />
      </div>
    );
  if (!vat) return <DetailSkeleton />;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const priceable = Number.isFinite(body.monthlyKobo) && Number.isFinite(body.yearlyKobo) && body.monthlyKobo > 0;
  const changes = plan
    ? diffVersions(plan, {
        ...plan,
        ...body,
        limits: { ...plan.limits, ...body.limits },
        features: FEATURE_KEYS.filter((k) => FEATURES[k].core || body.features.includes(k)),
      })
    : null;

  const save = async () => {
    setProblem(null);
    if (!plan) return setConfirming(true);
    setChecking(true);
    try {
      setPreview(await authRequest<Preview>(`/api/plans/${plan.key}/preview`, "POST", { plan: body }));
      setConfirming(true);
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setChecking(false);
    }
  };

  const text = (
    id: string,
    label: string,
    k: keyof Form,
    { hint, numeric }: { hint?: string; numeric?: boolean } = {},
    field = String(k),
  ) => (
    <Field id={id} label={label} hint={hint} error={error(field)}>
      {(a11y) => (
        <Input
          {...a11y}
          inputMode={numeric ? "decimal" : undefined}
          value={form[k] as string}
          onChange={(e) => set(k, e.target.value as never)}
        />
      )}
    </Field>
  );

  return (
    <div className="space-y-6">
      {back}
      <PageHeader
        title={plan ? `Edit ${plan.name}` : "Add a plan"}
        description={
          plan
            ? `Version ${plan.version}. A change to what businesses on it pay or get makes a new version; you choose when they move.`
            : "What a new kind of business pays and gets. It's offered at sign-up once it's saved, unless you hide it."
        }
      />
      {problem && !problem.field && <FormAlert title={problem.message} />}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[180px_minmax(0,1fr)_360px]">
        <nav aria-label="Sections" className="hidden 2xl:block">
          <ul className="sticky top-24 space-y-1 text-sm">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="block rounded-md px-3 py-1.5 text-fg-muted hover:bg-surface-subtle hover:text-fg"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <form
          noValidate
          className="min-w-0 space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <section id="basics">
            <Panel label="Basics" title="Basics">
              <div className="space-y-4">
                {text("plan-name", "Name", "name")}
                <Field
                  id="plan-description"
                  label="Description"
                  hint="One line on the plan card and at sign-up."
                  error={error("description")}
                >
                  {(a11y) => (
                    <Textarea
                      {...a11y}
                      rows={2}
                      maxLength={300}
                      value={form.description}
                      onChange={(e) => set("description", e.target.value)}
                    />
                  )}
                </Field>
              </div>
            </Panel>
          </section>
          <section id="pricing">
            <Panel label="Pricing" title="Pricing" description="In naira, before VAT. Zero for a plan priced by deal.">
              <div className="grid gap-4 sm:grid-cols-2">
                {text("plan-monthly", "Monthly price (₦)", "monthly", { numeric: true }, "monthlyKobo")}
                {text(
                  "plan-yearly",
                  "Yearly price (₦)",
                  "yearly",
                  {
                    numeric: true,
                    hint:
                      body.monthlyKobo > 0 && body.yearlyKobo > 0 && body.yearlyKobo < body.monthlyKobo * 12
                        ? `Saves ${Math.round((1 - body.yearlyKobo / (body.monthlyKobo * 12)) * 100)}% against monthly.`
                        : "Twelve months, or less to reward paying yearly.",
                  },
                  "yearlyKobo",
                )}
              </div>
            </Panel>
          </section>
          <section id="limits">
            <Panel label="Farms and limits" title="Farms and limits" description="Leave a limit empty for unlimited.">
              <div className="grid gap-4 sm:grid-cols-2">
                {text(
                  "plan-farms",
                  "Farms included",
                  "farms",
                  { numeric: true, hint: "Empty for unlimited." },
                  "farmsIncluded",
                )}
                {text(
                  "plan-extra",
                  "Each extra farm (₦)",
                  "extraFarm",
                  { numeric: true, hint: "Empty: no extra farms." },
                  "extraFarmKobo",
                )}
                {text("plan-team", "Team", "team", { numeric: true }, "limits.team")}
                {text("plan-houses", "Houses", "houses", { numeric: true }, "limits.houses")}
                {text("plan-batches", "Active batches", "batches", { numeric: true }, "limits.active_batches")}
              </div>
            </Panel>
          </section>
          <section id="features">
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
                          set(
                            "features",
                            e.target.checked ? [...form.features, k] : form.features.filter((x) => x !== k),
                          )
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
          </section>
          <section id="trial">
            <Panel label="Trial" title="Trial">
              <div className="space-y-4">
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-fg">Offer a free trial</span>
                  <ToggleSwitch
                    checked={form.trialOn}
                    onChange={(v) => set("trialOn", v)}
                    ariaLabel="Offer a free trial"
                  />
                </label>
                {form.trialOn && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {text("plan-trial-days", "Days", "trialDays", { numeric: true }, "trial.days")}
                    <label className="flex items-center justify-between gap-3 self-end pb-3 text-sm">
                      <span className="text-fg">Card needed to start</span>
                      <ToggleSwitch
                        checked={form.card}
                        onChange={(v) => set("card", v)}
                        ariaLabel="Card needed to start"
                      />
                    </label>
                  </div>
                )}
              </div>
            </Panel>
          </section>
          <section id="visibility">
            <Panel label="Visibility" title="Visibility">
              <div className="space-y-4 text-sm">
                <label className="flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-fg">Offered at sign-up and on the billing page</span>
                    <span className="block text-xs text-fg-muted">
                      Hidden plans are given by Fowlex, like Enterprise.
                    </span>
                  </span>
                  <ToggleSwitch
                    checked={form.public}
                    onChange={(v) => set("public", v)}
                    ariaLabel="Offered at sign-up"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-fg">The default plan</span>
                    <span className="block text-xs text-fg-muted">New businesses get it when nobody chooses one.</span>
                  </span>
                  <ToggleSwitch
                    checked={form.isDefault}
                    onChange={(v) => set("isDefault", v)}
                    ariaLabel="The default plan"
                  />
                </label>
              </div>
            </Panel>
          </section>
        </form>
        <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Panel
            label="Price preview"
            title="What a business pays"
            description="As checkout will charge it, with VAT now."
          >
            {priceable ? (
              <PricePreview
                plan={{ ...body, name: form.name || "This plan" }}
                vat={vat}
                farms={farmCases(body)}
                compact
              />
            ) : (
              <p className="text-sm text-fg-muted">
                Enter a monthly price to see it. A plan at zero is priced by deal.
              </p>
            )}
          </Panel>
          {changes && (
            <Panel label="What's changed" title="What's changed">
              {!dirty ? (
                <p className="text-sm text-fg-muted">Nothing yet.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {changes.fields.map((c) => (
                    <li key={c.label}>
                      <span className="text-fg-muted">{c.label}:</span>{" "}
                      <span className="line-through decoration-danger/40">{c.from}</span> →{" "}
                      <span className="font-semibold text-fg">{c.to}</span>
                    </li>
                  ))}
                  {changes.added.map((k) => (
                    <li key={k} className="text-success-fg">
                      + {FEATURES[k].label}
                    </li>
                  ))}
                  {changes.removed.map((k) => (
                    <li key={k} className="text-danger-fg">
                      − {FEATURES[k].label}
                    </li>
                  ))}
                  {!changes.fields.length && !changes.added.length && !changes.removed.length && (
                    <li className="text-fg-muted">Visibility or default</li>
                  )}
                </ul>
              )}
            </Panel>
          )}
        </aside>
      </div>

      <div className="sticky bottom-3 z-20 rounded-xl border border-line bg-surface/95 shadow-pop backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-sm text-fg-muted" aria-live="polite">
            {dirty ? "Unsaved changes." : plan ? "No changes yet." : "Fill in the plan, then add it."}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => router.push(planKey ? `/plans/${planKey}` : "/plans")}>
              Cancel
            </Button>
            <Button
              onClick={() => void save()}
              loading={checking}
              disabled={!dirty && !!plan}
              reason={!dirty && plan ? "Change something first." : undefined}
            >
              {plan ? "Save" : "Add the plan"}
            </Button>
          </div>
        </div>
      </div>

      {plan ? (
        <ConfirmSheet
          open={confirming}
          onClose={() => setConfirming(false)}
          title={`Save ${form.name || plan.name}`}
          subtitle={preview?.newVersion ? `Saved as version ${plan.version + 1}` : "Saved to this version"}
          consequences={
            !preview
              ? []
              : preview.newVersion
                ? [
                    `What businesses pay or get changes, so it's saved as version ${plan.version + 1}. New businesses get it.`,
                    `${counted(preview.businesses.length, "business is", "businesses are")} on ${plan.name}. ${move === "now" ? "They move to it now." : move === "renewal" ? "Each moves at its next renewal." : "They stay on the version they're on."}`,
                    ...(move === "never"
                      ? []
                      : [
                          `Monthly revenue changes by ${preview.monthlyChangeKobo >= 0 ? "+" : "−"}${naira(Math.abs(preview.monthlyChangeKobo))} once they've all moved.`,
                        ]),
                  ]
                : preview.changesTerms
                  ? ["Nobody is on this version yet, so it's changed in place."]
                  : [
                      `It doesn't change what businesses pay or get: the ${counted(preview.businesses.length, "business", "businesses")} on it see it at once.`,
                    ]
          }
          confirmLabel="Save"
          onConfirm={async (reason) => {
            await authRequest(`/api/plans/${plan.key}`, "PATCH", {
              plan: body,
              reason,
              move: preview?.newVersion ? move : "never",
            });
            done(`${form.name} saved`);
            router.push(`/plans/${plan.key}`);
          }}
        >
          {preview?.newVersion && (
            <div className="space-y-4">
              <Segmented
                label="When they move"
                value={move}
                onChange={setMove}
                options={[
                  { value: "now", label: "Now" },
                  { value: "renewal", label: "At renewal" },
                  { value: "never", label: "Never" },
                ]}
              />
              <div className="max-h-72 overflow-y-auto rounded-xl border border-line">
                <table className="w-full text-sm">
                  <caption className="sr-only">Who this affects</caption>
                  <thead className="sticky top-0 bg-surface-subtle text-xs text-fg-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-semibold">
                        Business
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">
                        Pays now
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">
                        On the new terms
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.businesses.map((b) => (
                      <tr key={b.id} className="border-t border-line">
                        <th scope="row" className="px-3 py-2 text-left font-normal">
                          <span className="block text-fg">{b.name}</span>
                          <span className="block text-xs text-fg-muted">
                            v{b.version}
                            {b.interval
                              ? ` · ${b.interval} · ${counted(b.farms ?? 1, "farm")}`
                              : " · no subscription yet"}
                            {b.hasDeal ? " · deal" : ""}
                          </span>
                        </th>
                        <td className="num px-3 py-2 text-right text-fg-muted">
                          {b.nowKobo == null ? "–" : naira(b.nowKobo)}
                        </td>
                        <td
                          className={cn(
                            "num px-3 py-2 text-right font-semibold",
                            b.afterKobo != null && b.nowKobo != null && b.afterKobo > b.nowKobo
                              ? "text-warning-fg"
                              : "text-fg",
                          )}
                        >
                          {b.afterKobo == null ? "–" : naira(b.afterKobo)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </ConfirmSheet>
      ) : (
        <ConfirmSheet
          open={confirming}
          onClose={() => setConfirming(false)}
          title={`Add ${form.name || "the plan"}`}
          consequences={[
            body.monthlyKobo
              ? `${naira(body.monthlyKobo)} a month, ${naira(body.yearlyKobo)} a year, before VAT.`
              : "Priced by deal.",
            form.public ? "Offered at sign-up and on the billing page." : "Hidden: Fowlex gives it by hand.",
            ...(form.isDefault ? ["New businesses get it when nobody chooses one."] : []),
          ]}
          confirmLabel="Add the plan"
          onConfirm={async (reason) => {
            const made = await authRequest<PlanView>("/api/plans", "POST", { plan: body, reason });
            done(`${made.name} added`);
            router.push(`/plans/${made.key}`);
          }}
        />
      )}
    </div>
  );
}
