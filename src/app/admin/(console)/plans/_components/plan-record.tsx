"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, ArrowLeft, Check, Eye, EyeOff, Minus, Pencil, Users } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { DetailLayout, readTab } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { CopyButton } from "@/components/kit/copy-button";
import { Timeline } from "@/components/kit/timeline";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-classes";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { CatalogPlan, PlanHistoryEntry, SubscriberRow } from "@/lib/plans/catalog";
import { FEATURE_KEYS, FEATURES } from "@/lib/plans/features";
import type { PlanView } from "@/lib/plans/service";
import { counted } from "@/lib/words";
import { useCrumb } from "../../../_components/crumb";

import { limitText, naira, PlanBadges, trialText } from "./plan-words";
import { farmCases, PricePreview } from "./price-preview";
import { VersionDiff } from "./version-diff";

type Version = PlanView & { subscribers: number; createdByName: string | null };
export type PlanDetail = {
  plan: CatalogPlan;
  versions: Version[];
  subscribers: SubscriberRow[];
  history: PlanHistoryEntry[];
  vat: { vatOn: boolean; vatRate: number };
};

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "subscribers", label: "Subscribers" },
  { id: "versions", label: "Versions" },
  { id: "history", label: "History" },
];
const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  trialing: { label: "Trialing", tone: "info" },
  past_due: { label: "Past due", tone: "warning" },
  grace: { label: "Grace", tone: "warning" },
  read_only: { label: "Read-only", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  none: { label: "No subscription", tone: "neutral" },
};
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
      })
    : "–";

/**
 * One plan (the plans redo): its header with status and actions (Edit, Show or Hide, Archive or
 * Restore), a facts rail, and tabs: what it includes and what a business pays (priceOf), every
 * business on it, its versions with a diff, and its history.
 */
export function PlanRecord({ planKey, canEdit }: { planKey: string; canEdit: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const tab = readTab(TABS, params.get("tab") ?? undefined);
  const [data, setData] = React.useState<PlanDetail | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [asking, setAsking] = React.useState<"shown" | "archive" | null>(null);
  const [version, setVersion] = React.useState("");

  React.useEffect(() => {
    let live = true;
    authRequest<PlanDetail>(`/api/plans/${planKey}`, "GET")
      .then((d) => {
        if (!live) return;
        setData(d);
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [planKey, turn]);
  const reload = () => setTurn((t) => t + 1);
  useCrumb(data?.plan.name);

  const back = (
    <Link
      href="/plans"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-fg hover:underline"
    >
      <ArrowLeft className="size-4" aria-hidden /> Plans
    </Link>
  );
  if (failure)
    return (
      <div className="space-y-4">
        {back}
        <FormAlert title={failure.message} />
      </div>
    );
  if (!data) return <DetailSkeleton />;
  const { plan } = data;
  const archived = !!plan.archivedAt;

  const subscribers = version ? data.subscribers.filter((s) => String(s.version) === version) : data.subscribers;
  const columns: Column<SubscriberRow>[] = [
    {
      id: "business",
      header: "Business",
      cell: (s) => <span className="font-semibold text-fg">{s.business || "A business"}</span>,
      sortValue: (s) => s.business,
      csv: (s) => s.business,
    },
    {
      id: "version",
      header: "Version",
      cell: (s) => `v${s.version}`,
      sortValue: (s) => s.version,
      csv: (s) => s.version,
    },
    {
      id: "status",
      header: "Status",
      cell: (s) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={STATUS[s.status]?.tone ?? "neutral"}>{STATUS[s.status]?.label ?? s.status}</Badge>
          {s.paused && <Badge>Paused</Badge>}
        </span>
      ),
      sortValue: (s) => s.status,
      csv: (s) => s.status,
    },
    {
      id: "terms",
      header: "Interval and farms",
      cell: (s) =>
        s.interval ? `${s.interval === "yearly" ? "Yearly" : "Monthly"} · ${counted(s.farms ?? 1, "farm")}` : "–",
      csv: (s) => (s.interval ? `${s.interval}, ${s.farms} farms` : ""),
      hideBelow: "md",
    },
    {
      id: "pays",
      header: "Pays each period",
      cell: (s) => (
        <span className="num">
          {s.totalKobo == null ? "–" : naira(s.totalKobo)}
          {s.hasDeal && <span className="text-xs text-fg-muted"> · deal</span>}
        </span>
      ),
      sortValue: (s) => s.totalKobo ?? -1,
      csv: (s) => (s.totalKobo == null ? "" : s.totalKobo / 100),
      align: "right",
    },
    {
      id: "mrr",
      header: "A month",
      cell: (s) => <span className="num">{naira(s.monthlyKobo)}</span>,
      sortValue: (s) => s.monthlyKobo,
      csv: (s) => s.monthlyKobo / 100,
      align: "right",
      hideBelow: "lg",
      total: (rows) => <span className="num font-semibold">{naira(rows.reduce((n, s) => n + s.monthlyKobo, 0))}</span>,
    },
    {
      id: "next",
      header: "Next charge",
      cell: (s) => day(s.nextChargeAt),
      sortValue: (s) => s.nextChargeAt ?? "",
      csv: (s) => s.nextChargeAt ?? "",
      hideBelow: "lg",
    },
    {
      id: "moving",
      header: "Moving to",
      cell: (s) => (s.movingTo ? `v${s.movingTo} at renewal` : ""),
      csv: (s) => s.movingTo ?? "",
      defaultHidden: true,
    },
  ];

  const facts: [string, React.ReactNode][] = [
    ["Monthly", plan.monthlyKobo ? naira(plan.monthlyKobo) : "By deal"],
    [
      "Yearly",
      plan.monthlyKobo
        ? `${naira(plan.yearlyKobo)}${plan.yearlySavingPercent ? ` (saves ${plan.yearlySavingPercent}%)` : ""}`
        : "By deal",
    ],
    [
      "Farms",
      `${limitText(plan.farmsIncluded)}${plan.extraFarmKobo == null ? "" : `, then ${naira(plan.extraFarmKobo)} each`}`,
    ],
    ["Trial", trialText(plan.trial)],
    [
      "On it",
      `${plan.subscribers.toLocaleString("en-NG")} (${plan.paying.toLocaleString("en-NG")} paying${plan.trialing ? `, ${plan.trialing} on trial` : ""})`,
    ],
    [
      "Key",
      <span key="key" className="inline-flex items-center gap-1.5">
        <code className="font-mono text-xs">{plan.key}</code>
        <CopyButton value={plan.key} label="Copy the key" />
      </span>,
    ],
    ["Monthly revenue", naira(plan.mrrKobo)],
    ["Moving at renewal", plan.movingAtRenewal ? counted(plan.movingAtRenewal, "business", "businesses") : "None"],
    ["This version since", day(plan.createdAt)],
  ];

  return (
    <div className="space-y-4">
      {back}
      <DetailLayout
        title={plan.name}
        status={
          <>
            <span className="font-mono text-sm text-fg-subtle">v{plan.version}</span>
            <PlanBadges plan={plan} />
          </>
        }
        meta={[plan.description || "No description."]}
        actions={
          canEdit && (
            <>
              {!archived && (
                <Link href={`/plans/${plan.key}/edit`} className={buttonClasses({})}>
                  <Pencil aria-hidden /> Edit
                </Link>
              )}
              {!archived && (
                <Button variant="secondary" onClick={() => setAsking("shown")}>
                  {plan.public ? <EyeOff aria-hidden /> : <Eye aria-hidden />} {plan.public ? "Hide" : "Show"}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => setAsking("archive")}
                disabled={!archived && plan.isDefault}
                reason={
                  !archived && plan.isDefault
                    ? "New businesses get this plan: make another the default first."
                    : undefined
                }
              >
                {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} {archived ? "Restore" : "Archive"}
              </Button>
            </>
          )
        }
        tabs={TABS.map((t) =>
          t.id === "subscribers"
            ? { ...t, label: `Subscribers (${plan.subscribers})` }
            : t.id === "versions"
              ? { ...t, label: `Versions (${data.versions.length})` }
              : t,
        )}
        tab={tab}
        path={`/plans/${plan.key}`}
        facts={
          <dl className="space-y-3 text-sm">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-fg-subtle">{k}</dt>
                <dd className="num text-fg">{v}</dd>
              </div>
            ))}
          </dl>
        }
      >
        {tab === "overview" && (
          <div className="space-y-6">
            <Panel
              label="What a business pays"
              title="What a business pays"
              description="Worked out as checkout charges it, with VAT now. Deals change what one business pays."
            >
              {plan.monthlyKobo ? (
                <PricePreview plan={plan} vat={data.vat} farms={farmCases(plan)} />
              ) : (
                <p className="text-sm text-fg-muted">Priced by deal, for each business.</p>
              )}
            </Panel>
            <Panel label="What it includes" title="What it includes" flush>
              <ul className="grid gap-x-6 px-5 py-4 text-sm sm:grid-cols-2">
                {FEATURE_KEYS.map((k) => {
                  const on = plan.features.includes(k);
                  return (
                    <li key={k} className="flex items-center gap-2 py-1.5">
                      {on ? (
                        <Check className="size-4 shrink-0 text-success" aria-label="Included" />
                      ) : (
                        <Minus className="size-4 shrink-0 text-fg-subtle" aria-label="Not included" />
                      )}
                      <span className={on ? "text-fg" : "text-fg-subtle"}>{FEATURES[k].label}</span>
                    </li>
                  );
                })}
              </ul>
              <dl className="grid grid-cols-3 gap-4 border-t border-line px-5 py-4 text-sm">
                {(
                  [
                    ["Team", plan.limits.team],
                    ["Houses", plan.limits.houses],
                    ["Active batches", plan.limits.active_batches],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-fg-subtle">{k}</dt>
                    <dd className="num font-semibold text-fg">{limitText(v)}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          </div>
        )}
        {tab === "subscribers" && (
          <DataTable
            label="Subscribers"
            rows={subscribers}
            columns={columns}
            getRowId={(s) => s.businessId}
            searchPlaceholder="Search businesses"
            onRowClick={(s) => router.push(`/businesses/${s.businessId}`)}
            rowLabel={(s) => `Open ${s.business}`}
            csv={{ filename: `fowlex-${plan.key}-subscribers` }}
            filtered={!!version}
            initialSort={{ id: "business", dir: "asc" }}
            toolbar={
              data.versions.length > 1 && (
                <FilterMenu
                  label="Version"
                  value={version}
                  options={data.versions.map((v) => ({
                    value: String(v.version),
                    label: `v${v.version} (${v.subscribers})`,
                  }))}
                  onChange={setVersion}
                />
              )
            }
            empty={
              <EmptyState
                icon={<Users />}
                title="Nobody on it yet"
                description="Businesses that choose it, or that Fowlex puts on it, show here with what each pays."
              />
            }
          />
        )}
        {tab === "versions" && <VersionDiff versions={data.versions} />}
        {tab === "history" && (
          <Panel label="History" title="History" description="Every change made in the console, with who and why.">
            <Timeline
              events={data.history.map((h) => ({
                id: h.id,
                at: h.at,
                title: h.title,
                detail: h.reason,
                actor: h.actor,
                tone: h.tone,
              }))}
              empty="Nothing has been changed in the console yet."
            />
          </Panel>
        )}
      </DetailLayout>

      {canEdit && (
        <>
          <ConfirmSheet
            open={asking === "shown"}
            onClose={() => setAsking(null)}
            title={plan.public ? `Hide ${plan.name}` : `Show ${plan.name}`}
            consequences={
              plan.public
                ? [
                    "Sign-up and the billing page stop offering it.",
                    `The ${counted(plan.subscribers, "business", "businesses")} on it keep it, at their price.`,
                  ]
                : ["Sign-up and the billing page offer it again, in its place in the order."]
            }
            confirmLabel={plan.public ? "Hide it" : "Show it"}
            onConfirm={async (reason) => {
              await authRequest(`/api/plans/${plan.key}/shown`, "POST", { public: !plan.public, reason });
              done(plan.public ? `${plan.name} hidden` : `${plan.name} shown`);
              reload();
            }}
          />
          <ConfirmSheet
            open={asking === "archive"}
            onClose={() => setAsking(null)}
            title={archived ? `Restore ${plan.name}` : `Archive ${plan.name}`}
            destructive={!archived}
            consequences={
              archived
                ? ["It's back in use, still hidden: show it to offer it at sign-up again."]
                : [
                    "Nobody new can choose it, and it's hidden from sign-up and billing.",
                    `The ${counted(plan.subscribers, "business", "businesses")} on it stay on it, at their price, until moved.`,
                    ...(plan.movingAtRenewal
                      ? [
                          `${counted(plan.movingAtRenewal, "business", "businesses")} set to move to it at renewal will stay where they are.`,
                        ]
                      : []),
                  ]
            }
            confirmLabel={archived ? "Restore it" : "Archive it"}
            onConfirm={async (reason) => {
              await authRequest(`/api/plans/${plan.key}/archive`, "POST", { archived: !archived, reason });
              done(archived ? `${plan.name} restored` : `${plan.name} archived`);
              reload();
            }}
          />
        </>
      )}
    </div>
  );
}
