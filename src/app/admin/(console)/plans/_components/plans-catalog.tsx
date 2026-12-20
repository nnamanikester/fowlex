"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, Check, GripVertical, LayoutList, Minus, Plus } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { PageTabs } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { PageHeader } from "@/components/kit/page-header";
import { StatCardSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { SavedViews } from "@/components/tables/saved-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-classes";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { CatalogPlan } from "@/lib/plans/catalog";
import { FEATURE_KEYS, FEATURES } from "@/lib/plans/features";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";

import { limitText, naira, PlanBadges, trialText } from "./plan-words";

type Catalog = {
  plans: CatalogPlan[];
  totals: { plans: number; subscribers: number; paying: number; mrrKobo: number };
  vat: { vatOn: boolean; vatRate: number };
};
const VIEWS = ["live", "hidden", "archived", "all"] as const;
type View = (typeof VIEWS)[number];
const inView = (p: CatalogPlan, view: View) =>
  view === "all"
    ? true
    : view === "archived"
      ? !!p.archivedAt
      : view === "hidden"
        ? !p.archivedAt && !p.public
        : !p.archivedAt;
const TABS = [
  { id: "catalog", label: "Catalog" },
  { id: "matrix", label: "Feature matrix" },
];

/**
 * The plans catalog (the plans redo): what plans earn (a strip), views by state with counts, and
 * either the plans as cards (each opening its record; reorder by dragging or the keyboard) or the
 * feature matrix of every feature and limit against every plan. Changes need plans.edit.
 */
export function PlansCatalog({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get("view") ?? "") ? (params.get("view") as View) : "live";
  const tab = params.get("tab") === "matrix" ? "matrix" : "catalog";
  const [data, setData] = React.useState<Catalog | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [ordering, setOrdering] = React.useState<CatalogPlan[] | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    authRequest<Catalog>("/api/plans", "GET")
      .then((d) => {
        if (!live) return;
        setData(d);
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [turn]);

  const apply = (next: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries({ ...next, ...(tab === "matrix" && { tab }) }).filter(([, v]) => v));
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  const count = (v: View) => data?.plans.filter((p) => inView(p, v)).length;
  const shown = data?.plans.filter((p) => inView(p, view)) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plans"
        description="What businesses choose from: prices, farms, limits, features and trials, and what each plan earns."
        actions={
          canEdit && (
            <Link href="/plans/new" className={buttonClasses({})}>
              <Plus aria-hidden /> Add a plan
            </Link>
          )
        }
      />

      <section aria-label="Plans at a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {data ? (
          <>
            <StatCard label="Plans in use" value={data.totals.plans} />
            <StatCard label="Businesses on a plan" value={data.totals.subscribers.toLocaleString("en-NG")} />
            <StatCard
              label="Paying"
              value={data.totals.paying.toLocaleString("en-NG")}
              hint={`${data.totals.subscribers - data.totals.paying} on trial, free or paused`}
            />
            <StatCard
              label="Monthly revenue"
              value={naira(data.totals.mrrKobo)}
              hint="Before VAT; yearly ÷ 12"
              className="col-span-2 lg:col-span-1"
            />
          </>
        ) : (
          [0, 1, 2, 3].map((i) => <StatCardSkeleton key={i} spark={false} />)
        )}
      </section>

      <div className="space-y-4">
        <PageTabs tabs={TABS} tab={tab} path="/plans" query={{ view: view === "live" ? undefined : view }} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SavedViews
            storageKey="plans"
            current={view === "live" ? {} : { view }}
            onApply={(f) => apply(f)}
            views={[
              { id: "live", label: "In use", filters: {}, count: count("live") },
              { id: "hidden", label: "Hidden", filters: { view: "hidden" }, count: count("hidden") },
              { id: "archived", label: "Archived", filters: { view: "archived" }, count: count("archived") },
              { id: "all", label: "All", filters: { view: "all" }, count: count("all") },
            ]}
          />
          {canEdit && tab === "catalog" && data && !ordering && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setOrdering(data.plans.filter((p) => !p.archivedAt))}
              disabled={data.plans.filter((p) => !p.archivedAt).length < 2}
            >
              <GripVertical aria-hidden /> Reorder
            </Button>
          )}
        </div>
      </div>

      {failure && <FormAlert title={failure.message} />}
      {!data && !failure && <CardsSkeleton />}
      {data && ordering ? (
        <Reorder
          plans={ordering}
          onChange={setOrdering}
          onCancel={() => setOrdering(null)}
          onSave={() => setSaving(true)}
        />
      ) : data && tab === "matrix" ? (
        <FeatureMatrix plans={shown} />
      ) : data && shown.length ? (
        <ul aria-label="Plans" className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map((p) => (
            <li key={p.key}>
              <PlanCard plan={p} />
            </li>
          ))}
        </ul>
      ) : (
        data && (
          <EmptyState
            icon={<LayoutList />}
            title={view === "live" ? "No plans yet" : "None here"}
            description={
              view === "archived"
                ? "Archived plans are offered to nobody new; the businesses on them stay until moved."
                : view === "hidden"
                  ? "Hidden plans aren't offered at sign-up; Fowlex gives them by hand, like Enterprise."
                  : "Plans are what businesses choose from at sign-up and on their billing page."
            }
          />
        )
      )}

      {ordering && (
        <ConfirmSheet
          open={saving}
          onClose={() => setSaving(false)}
          title="Save the order"
          consequences={[
            `Sign-up and the billing page show them as: ${ordering.map((p) => p.name).join(", ")}.`,
            "Nobody's plan or price changes.",
          ]}
          confirmLabel="Save the order"
          onConfirm={async (reason) => {
            await authRequest("/api/plans/order", "POST", {
              keys: [...ordering, ...data!.plans.filter((p) => p.archivedAt)].map((p) => p.key),
              reason,
            });
            setOrdering(null);
            done("Order saved");
            setTurn((t) => t + 1);
          }}
        />
      )}
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-64 animate-pulse rounded-xl border border-line bg-surface" />
      ))}
    </div>
  );
}

/** One plan as a card: price, farms, trial, who's on it by version, and what it earns. */
function PlanCard({ plan }: { plan: CatalogPlan }) {
  return (
    <Link
      href={`/plans/${plan.key}`}
      aria-label={`Open ${plan.name}`}
      className="focus-ring group flex h-full flex-col rounded-xl border border-line bg-surface shadow-card transition hover:border-line-strong hover:shadow-pop"
    >
      <div className="space-y-2 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-bold text-fg-heading group-hover:text-brand-fg">{plan.name}</span>
          <span className="font-mono text-xs text-fg-subtle">v{plan.version}</span>
          <PlanBadges plan={plan} />
        </div>
        <p className="line-clamp-2 min-h-10 text-sm text-fg-muted">{plan.description || "No description."}</p>
        <p className="flex flex-wrap items-baseline gap-x-2">
          {plan.monthlyKobo ? (
            <>
              <span className="num text-2xl font-extrabold tracking-tight text-fg-heading">
                {naira(plan.monthlyKobo)}
              </span>
              <span className="text-sm text-fg-muted">a month</span>
              <span className="num text-xs text-fg-subtle">
                {naira(plan.yearlyKobo)} a year{plan.yearlySavingPercent ? ` · saves ${plan.yearlySavingPercent}%` : ""}
              </span>
            </>
          ) : (
            <span className="text-2xl font-extrabold tracking-tight text-fg-heading">By deal</span>
          )}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line px-5 py-4 text-sm">
        <div>
          <dt className="text-xs text-fg-subtle">On it</dt>
          <dd className="num font-semibold text-fg">
            {plan.subscribers.toLocaleString("en-NG")}{" "}
            <span className="font-normal text-fg-muted">({plan.paying.toLocaleString("en-NG")} paying)</span>
          </dd>
          <dd className="text-xs text-fg-muted">
            {plan.byVersion.length > 1
              ? plan.byVersion.map((v) => `v${v.version}: ${v.subscribers}`).join(" · ")
              : plan.trialing
                ? `${plan.trialing} on trial`
                : plan.subscribers
                  ? "All on this version"
                  : "Nobody yet"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-subtle">Monthly revenue</dt>
          <dd className="num font-semibold text-fg">{naira(plan.mrrKobo)}</dd>
          {plan.movingAtRenewal > 0 && (
            <dd className="text-xs text-fg-muted">
              {counted(plan.movingAtRenewal, "business", "businesses")} moving at renewal
            </dd>
          )}
        </div>
        <div>
          <dt className="text-xs text-fg-subtle">Farms</dt>
          <dd className="num text-fg">{limitText(plan.farmsIncluded)}</dd>
          <dd className="text-xs text-fg-muted">
            {plan.extraFarmKobo == null ? "No extra farms" : `${naira(plan.extraFarmKobo)} each extra`}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-subtle">Trial</dt>
          <dd className="text-fg">{trialText(plan.trial)}</dd>
        </div>
      </dl>
      <p className="mt-auto border-t border-line px-5 py-3 text-xs text-fg-muted">
        {counted(plan.features.length, "feature")} · Team {limitText(plan.limits.team)} · Houses{" "}
        {limitText(plan.limits.houses)} · Batches {limitText(plan.limits.active_batches)}
      </p>
    </Link>
  );
}

/** Reorder: drag a row, or move it with its buttons or Alt+↑/↓; saved once, with a reason. */
function Reorder({
  plans,
  onChange,
  onCancel,
  onSave,
}: {
  plans: CatalogPlan[];
  onChange: (next: CatalogPlan[]) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [dragging, setDragging] = React.useState<string | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= plans.length) return;
    const next = [...plans];
    const [p] = next.splice(from, 1);
    next.splice(to, 0, p);
    onChange(next);
  };
  return (
    <section aria-label="Reorder plans" className="space-y-3">
      <p className="text-sm text-fg-muted">
        Drag the plans into the order sign-up shows them, or move one with its arrows (Alt+↑ and Alt+↓ when it&apos;s
        focused).
      </p>
      <ol className="divide-y divide-line rounded-xl border border-line bg-surface">
        {plans.map((p, i) => (
          <li
            key={p.key}
            draggable
            tabIndex={0}
            aria-label={`${i + 1}. ${p.name}`}
            onDragStart={() => setDragging(p.key)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => {
              e.preventDefault();
              const from = plans.findIndex((x) => x.key === dragging);
              if (dragging && from !== i) move(from, i);
            }}
            onKeyDown={(e) => {
              if (!e.altKey) return;
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              move(i, e.key === "ArrowUp" ? i - 1 : i + 1);
            }}
            className={cn(
              "focus-ring flex cursor-grab items-center gap-3 px-4 py-3 text-sm",
              dragging === p.key && "bg-brand-subtle",
            )}
          >
            <GripVertical className="size-4 shrink-0 text-fg-subtle" aria-hidden />
            <span className="num w-5 text-fg-subtle">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="font-semibold text-fg">{p.name}</span>{" "}
              <span className="text-fg-muted">{p.monthlyKobo ? `${naira(p.monthlyKobo)} a month` : "By deal"}</span>
            </span>
            {!p.public && <Badge>Hidden</Badge>}
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Move ${p.name} up`}
              disabled={i === 0}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp aria-hidden />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Move ${p.name} down`}
              disabled={i === plans.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown aria-hidden />
            </Button>
          </li>
        ))}
      </ol>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={onSave}>Save the order</Button>
      </div>
    </section>
  );
}

/** Every feature and limit against every plan, prices on top; feature names stay as it scrolls. */
export function FeatureMatrix({ plans }: { plans: CatalogPlan[] }) {
  if (!plans.length) return <EmptyState icon={<LayoutList />} title="None here" description="No plans in this view." />;
  const head = "sticky left-0 z-10 bg-surface px-4 py-2.5 text-left font-normal text-fg";
  const yes = <Check className="mx-auto size-4 text-success" aria-label="Included" />;
  const no = <Minus className="mx-auto size-4 text-fg-subtle" aria-label="Not included" />;
  const rows: { label: string; group?: string; cell: (p: CatalogPlan) => React.ReactNode }[] = [
    { group: "Price", label: "Monthly", cell: (p) => (p.monthlyKobo ? naira(p.monthlyKobo) : "By deal") },
    { label: "Yearly", cell: (p) => (p.monthlyKobo ? naira(p.yearlyKobo) : "By deal") },
    { label: "Farms included", cell: (p) => limitText(p.farmsIncluded) },
    { label: "Each extra farm", cell: (p) => (p.extraFarmKobo == null ? "None" : naira(p.extraFarmKobo)) },
    { label: "Trial", cell: (p) => trialText(p.trial) },
    { group: "Limits", label: "Team", cell: (p) => limitText(p.limits.team) },
    { label: "Houses", cell: (p) => limitText(p.limits.houses) },
    { label: "Active batches", cell: (p) => limitText(p.limits.active_batches) },
    ...FEATURE_KEYS.map((k, i) => ({
      group: i === 0 ? "Features" : undefined,
      label: FEATURES[k].core ? `${FEATURES[k].label} (every plan)` : FEATURES[k].label,
      cell: (p: CatalogPlan) => (p.features.includes(k) ? yes : no),
    })),
  ];
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">Feature matrix</caption>
        <thead className="bg-surface-subtle">
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-10 bg-surface-subtle px-4 py-3 text-left text-xs font-semibold text-fg-muted"
            >
              Plan
            </th>
            {plans.map((p) => (
              <th key={p.key} scope="col" className="px-4 py-3 text-center">
                <Link href={`/plans/${p.key}`} className="font-semibold text-fg-heading hover:text-brand-fg">
                  {p.name}
                </Link>
                <span className="block text-xs font-normal text-fg-subtle">
                  v{p.version} · {counted(p.subscribers, "business", "businesses")}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <React.Fragment key={r.label}>
              {r.group && (
                <tr className="border-t border-line bg-surface-subtle/60">
                  <th
                    scope="rowgroup"
                    colSpan={plans.length + 1}
                    className="px-4 py-2 text-left text-xs font-bold uppercase tracking-[0.12em] text-fg-muted"
                  >
                    {r.group}
                  </th>
                </tr>
              )}
              <tr className="border-t border-line">
                <th scope="row" className={head}>
                  {r.label}
                </th>
                {plans.map((p) => (
                  <td key={p.key} className="num px-4 py-2.5 text-center text-fg">
                    {r.cell(p)}
                  </td>
                ))}
              </tr>
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
