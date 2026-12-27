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
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { FEATURE_KEYS, FEATURES } from "@/lib/plans/features";
import type { PlanView } from "@/lib/plans/service";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";
import { useCrumb } from "../../../../_components/crumb";
import { naira } from "../plan-words";
import { farmCases, PricePreview } from "../price-preview";
import { diffVersions } from "../version-diff";

import { ChangesPanel } from "./changes-panel";
import { FeaturesPanel } from "./features-panel";
import { type Form, type Move, type Preview, type Vat, bodyOf, formOf } from "./helpers";
import { MoveTable } from "./move-table";
import { SaveBar } from "./save-bar";
import { SectionNav } from "./section-nav";
import { VisibilityPanel } from "./visibility-panel";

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
    { hint, numeric, placeholder }: { hint?: string; numeric?: boolean; placeholder?: string } = {},
    field = String(k),
  ) => (
    <Field id={id} label={label} hint={hint} error={error(field)}>
      {(a11y) => (
        <Input
          {...a11y}
          inputMode={numeric ? "numeric" : undefined}
          placeholder={placeholder}
          value={form[k] as string}
          onChange={(e) => set(k, (numeric ? e.target.value.replace(/[^\d]/g, "") : e.target.value) as never)}
        />
      )}
    </Field>
  );
  /** Naira, grouped as typed ("135,000"); pasted amounts with commas are read too. */
  const money = (
    id: string,
    label: string,
    k: "monthly" | "yearly" | "extraFarm",
    { hint, placeholder }: { hint?: string; placeholder?: string } = {},
    field: string,
  ) => (
    <Field id={id} label={label} hint={hint} error={error(field)}>
      {(a11y) => <MoneyInput {...a11y} group placeholder={placeholder} value={form[k]} onChange={(v) => set(k, v)} />}
    </Field>
  );

  return (
    <div className={cn("space-y-6 transition-[padding] duration-200", dirty && "pb-24")}>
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
        <SectionNav />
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
            <Panel
              label="Pricing"
              title="Pricing"
              description="In naira, before VAT. Leave at zero for a plan priced by deal."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                {money("plan-monthly", "Monthly price", "monthly", { placeholder: "0" }, "monthlyKobo")}
                {money(
                  "plan-yearly",
                  "Yearly price",
                  "yearly",
                  {
                    placeholder: "0",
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
            <Panel label="Farms and limits" title="Farms and limits" description="An empty limit is unlimited.">
              <div className="grid gap-4 sm:grid-cols-2">
                {text(
                  "plan-farms",
                  "Farms included",
                  "farms",
                  { numeric: true, placeholder: "Unlimited" },
                  "farmsIncluded",
                )}
                {money(
                  "plan-extra",
                  "Each extra farm",
                  "extraFarm",
                  { placeholder: "No extra farms" },
                  "extraFarmKobo",
                )}
                {text("plan-team", "Team", "team", { numeric: true, placeholder: "Unlimited" }, "limits.team")}
                {text("plan-houses", "Houses", "houses", { numeric: true, placeholder: "Unlimited" }, "limits.houses")}
                {text(
                  "plan-batches",
                  "Active batches",
                  "batches",
                  { numeric: true, placeholder: "Unlimited" },
                  "limits.active_batches",
                )}
              </div>
            </Panel>
          </section>
          <section id="features">
            <FeaturesPanel form={form} set={set} />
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
            <VisibilityPanel form={form} set={set} />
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
          {changes && <ChangesPanel changes={changes} dirty={dirty} />}
        </aside>
      </div>

      <SaveBar
        dirty={dirty}
        editing={!!plan}
        checking={checking}
        onCancel={() => router.push(planKey ? `/plans/${planKey}` : "/plans")}
        onSave={() => void save()}
      />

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
              <MoveTable preview={preview} />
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
