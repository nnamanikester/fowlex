"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, CircleDollarSign, Lock, NotebookPen, Receipt, Users, Wallet } from "lucide-react";

import { type BillingData, BillingSection } from "./billing-section";
import { DeletionSection } from "./deletion-section";
import { HabitsSection } from "./habits-section";
import { type FeaturesData, FeaturesSection } from "./features-section";
import { StandingSection } from "./standing-section";
import { SubscriptionAdmin } from "./subscription-admin";
import { TwoStepReset } from "./two-step-reset";
import { LookAsButton, type Visit, VisitsPanel } from "./visit-section";
import { SUB_TONES } from "./business-list";
import { useConsole } from "../../../_components/console-context";
import { FundBusinessSheet } from "../../treasury/_components/fund-business-sheet";
import { useCrumb } from "../../../_components/crumb";
import { FormAlert } from "@/components/auth";
import { DetailLayout, Facts, readTab } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline, type TimelineEvent } from "@/components/kit/timeline";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress } from "@/components/tables/use-paged";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { BusinessProfile, TimelineEntry } from "@/lib/admin/business-profile";
import type { Paged } from "@/lib/paging";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { STATUS_LABELS } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";

type BusinessData = FeaturesData & { business: { id: string; name: string; slug: string; status: string } };

export const BUSINESS_TABS = [
  { id: "overview", label: "Overview" },
  { id: "billing", label: "Billing" },
  { id: "people", label: "Farms and people" },
  { id: "usage", label: "Usage and features" },
  { id: "wallet", label: "Wallet" },
  { id: "support", label: "Support and notes" },
  { id: "timeline", label: "Timeline" },
];

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

/**
 * One business (plan step 7.3): a header that says where it stands, tabs for each part staff look
 * after (billing with every subscription action, farms and people, usage and features, wallet and
 * withdrawals, support and private notes, and a timeline of everything that happened), and a
 * facts rail. Each change happens in its own sheet with a reason, and shows on the timeline.
 */
export function BusinessPage({
  businessId,
  canOverride,
  canDeal = false,
  canChange = false,
  canDelete = false,
  canSuspend = false,
  canRefund = false,
  canCheck = false,
}: {
  businessId: string;
  canOverride: boolean;
  canDeal?: boolean;
  canChange?: boolean;
  /** data.delete: stop or confirm a data deletion; business.suspend: pause or resume one. */
  canDelete?: boolean;
  canSuspend?: boolean;
  /** refund.issue: give back part or all of a payment, through Paystack. */
  canRefund?: boolean;
  /** payments.check: ask Paystack about payments still waiting. */
  canCheck?: boolean;
}) {
  const { params, go } = useAddress();
  const tab = readTab(BUSINESS_TABS, params.get("tab"));
  // The timeline a page at a time on its tab; the overview shows the latest.
  const timelinePage = tab === "timeline" ? pageIn(params, "timelinePage") : 1;
  const [data, setData] = React.useState<BusinessData | null>(null);
  const [billing, setBilling] = React.useState<BillingData | null>(null);
  const [profile, setProfile] = React.useState<BusinessProfile | null>(null);
  const [timeline, setTimeline] = React.useState<Paged<TimelineEntry> | null>(null);
  const events = timeline?.rows ?? null;
  const [visits, setVisits] = React.useState<Visit[]>([]);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const base = `/api/businesses/${businessId}`;
  const featuresPath = `${base}/features`;
  const timelinePath = timelinePage > 1 ? `${base}/timeline?page=${timelinePage}` : `${base}/timeline`;
  useCrumb(data?.business.name);

  const reloadBilling = React.useCallback(async () => {
    setBilling(await authRequest<BillingData>(`${base}/billing`, "GET"));
  }, [base]);
  const reloadProfile = React.useCallback(async () => {
    setProfile(await authRequest<BusinessProfile>(`${base}/profile`, "GET"));
  }, [base]);
  const reloadVisits = React.useCallback(async () => {
    setVisits((await authRequest<{ visits: Visit[] }>(`${base}/visit`, "GET")).visits);
  }, [base]);
  const reloadTimeline = React.useCallback(async () => {
    setTimeline(await authRequest<Paged<TimelineEntry>>(timelinePath, "GET"));
  }, [timelinePath]);
  /** After a change: what it changed, and the timeline that now shows it. */
  const after = (fn: () => Promise<void>) => async () => {
    await Promise.all([fn(), reloadTimeline().catch(() => undefined)]);
  };

  React.useEffect(() => {
    let live = true;
    authRequest<BusinessData>(featuresPath, "GET")
      .then((result) => live && setData(result))
      .catch((e) => live && setFailure(e as AuthError));
    authRequest<BillingData>(`${base}/billing`, "GET")
      .then((result) => live && setBilling(result))
      .catch(() => {});
    authRequest<BusinessProfile>(`${base}/profile`, "GET")
      .then((result) => live && setProfile(result))
      .catch(() => {});
    authRequest<{ visits: Visit[] }>(`${base}/visit`, "GET")
      .then((result) => live && setVisits(result.visits))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [base, featuresPath]);
  React.useEffect(() => {
    let live = true;
    authRequest<Paged<TimelineEntry>>(timelinePath, "GET")
      .then((result) => live && setTimeline(result))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [timelinePath]);

  if (failure) return <FormAlert title={failure.message} />;
  if (!data) return <DetailSkeleton />;

  const sub = billing?.subscription;
  const owner = profile?.people.find((p) => p.role === "owner");
  const facts = (
    <>
      <Facts
        title="Facts"
        items={[
          { label: "Business ID", value: null, copy: data.business.id },
          { label: "Short name", value: <span className="font-mono text-sm">{data.business.slug}</span> },
          { label: "Owner", value: owner ? `${owner.name} (${owner.email})` : null },
          { label: "Plan", value: profile?.plan ? `${profile.plan.name} (v${profile.plan.version})` : null },
          { label: "Region", value: profile ? `${profile.business.countryCode} · ${profile.business.currency}` : null },
          { label: "Joined", value: day(profile?.business.createdAt) || null },
        ]}
      />
      {profile && (
        <Facts
          title="Money"
          items={[
            { label: "Wallet", value: formatNaira(profile.wallet.balance) },
            {
              label: "Withdrawals",
              value: profile.withdrawals.frozen ? (
                <Badge tone="danger">Frozen</Badge>
              ) : (
                <span className="text-fg">Open</span>
              ),
            },
          ]}
        />
      )}
    </>
  );

  return (
    <DetailLayout
      title={data.business.name}
      avatar={
        <span className="grid size-12 place-items-center rounded-xl bg-brand-subtle text-brand-fg" aria-hidden>
          <Building2 className="size-6" />
        </span>
      }
      status={
        <>
          {data.business.status !== "active" && (
            <Badge tone="danger">{data.business.status === "suspended" ? "Suspended" : "Closed"}</Badge>
          )}
          {/* Suspended says it all: the subscription's own status waits on the Billing tab. */}
          {sub && data.business.status === "active" && (
            <Badge tone={SUB_TONES[sub.status]}>{STATUS_LABELS[sub.status]}</Badge>
          )}
        </>
      }
      meta={[
        owner ? owner.email : data.business.slug,
        profile?.plan ? `${profile.plan.name}` : "No plan",
        profile?.business.createdAt ? `Joined ${day(profile.business.createdAt)}` : null,
      ].filter(Boolean)}
      actions={
        <LookAsButton
          base={base}
          businessName={data.business.name}
          ownerName={owner?.name ?? null}
          onStarted={() => void after(reloadVisits)()}
        />
      }
      tabs={BUSINESS_TABS}
      tab={tab}
      path={`/businesses/${businessId}`}
      facts={facts}
    >
      {tab === "overview" && (
        <>
          <OverviewTab profile={profile} billing={billing} events={events} businessId={businessId} />
          {profile && (
            <StandingSection
              base={base}
              businessName={data.business.name}
              status={profile.business.status}
              suspension={profile.business.suspension}
              deletionOpen={!!billing?.deletion && ["scheduled", "due", "paused"].includes(billing.deletion.status)}
              onChange={() =>
                void after(async () => {
                  await Promise.all([
                    reloadProfile(),
                    reloadBilling(),
                    authRequest<BusinessData>(featuresPath, "GET").then(setData),
                  ]);
                })()
              }
            />
          )}
        </>
      )}
      {tab === "billing" &&
        (billing ? (
          <>
            <BillingSection
              path={base}
              canDeal={canDeal}
              canChange={canChange}
              data={billing}
              onChange={after(reloadBilling)}
            />
            <SubscriptionAdmin
              path={base}
              subscription={billing.subscription}
              plans={billing.plans ?? []}
              payments={billing.payments ?? []}
              canChange={canChange}
              canRefund={canRefund}
              canCheck={canCheck}
              onChange={after(reloadBilling)}
            />
            {billing.deletion && (
              <DeletionSection
                path={base}
                businessName={data.business.name}
                deletion={billing.deletion}
                canDelete={canDelete}
                canSuspend={canSuspend}
                onChange={after(reloadBilling)}
              />
            )}
            <InvoicesPanel invoices={profile?.invoices ?? []} />
          </>
        ) : (
          <DetailSkeleton />
        ))}
      {tab === "people" && profile && (
        <PeopleTab profile={profile} businessId={businessId} onChange={() => void after(reloadProfile)()} />
      )}
      {tab === "usage" && (
        <>
          {profile && <UsagePanel usage={profile.usage} />}
          <FeaturesSection
            path={featuresPath}
            canChange={canOverride}
            data={data}
            onChange={after(async () => setData(await authRequest<BusinessData>(featuresPath, "GET")))}
          />
        </>
      )}
      {tab === "wallet" && profile && (
        <WalletTab profile={profile} business={data.business} onFunded={after(reloadProfile)} />
      )}
      {tab === "support" && profile && (
        <>
          <SupportTab profile={profile} base={base} onNote={after(reloadProfile)} />
          <VisitsPanel base={base} visits={visits} onChange={() => void after(reloadVisits)()} />
        </>
      )}
      {tab === "timeline" && (
        <Panel label="Timeline" title="Everything that happened" description="Newest first. Lagos time.">
          {timeline ? (
            <div className="space-y-4">
              <Timeline events={toEvents(timeline.rows)} empty="Nothing has happened here yet." />
              <ServerPager
                page={timeline.page}
                size={timeline.size}
                total={timeline.total}
                onPage={(p) => go({ timelinePage: p })}
              />
            </div>
          ) : (
            <DetailSkeleton />
          )}
        </Panel>
      )}
    </DetailLayout>
  );
}

const toEvents = (events: TimelineEntry[]): TimelineEvent[] =>
  events.map((e) => ({
    id: e.id,
    at: e.at,
    title: e.title,
    detail: e.detail || undefined,
    actor: e.actor || undefined,
    tone: e.tone,
  }));

function OverviewTab({
  profile,
  billing,
  events,
  businessId,
}: {
  profile: BusinessProfile | null;
  billing: BillingData | null;
  events: TimelineEntry[] | null;
  businessId: string;
}) {
  const sub = billing?.subscription;
  const cards: { label: string; value: React.ReactNode; icon: React.ReactNode; href: string }[] = [
    {
      label: "Subscription",
      value: sub ? STATUS_LABELS[sub.status] : "None",
      icon: <CircleDollarSign />,
      href: `/businesses/${businessId}?tab=billing`,
    },
    {
      label: "Farms and people",
      value: profile
        ? `${counted(profile.farms.filter((f) => f.status === "active").length, "farm")} · ${counted(profile.people.length, "person", "people")}`
        : "…",
      icon: <Users />,
      href: `/businesses/${businessId}?tab=people`,
    },
    {
      label: "Wallet",
      value: profile ? formatNaira(profile.wallet.balance) : "…",
      icon: <Wallet />,
      href: `/businesses/${businessId}?tab=wallet`,
    },
    {
      label: "Support",
      value: profile ? `${profile.support.filter((s) => s.status !== "resolved").length} open` : "…",
      icon: <NotebookPen />,
      href: `/businesses/${businessId}?tab=support`,
    },
  ];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            scroll={false}
            className="focus-ring flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong"
          >
            <span
              className="grid size-9 place-items-center rounded-lg bg-brand-subtle text-brand-fg [&_svg]:size-4"
              aria-hidden
            >
              {c.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-fg-muted">{c.label}</span>
              <span className="block truncate font-semibold text-fg">{c.value}</span>
            </span>
          </Link>
        ))}
      </div>
      {profile?.withdrawals.frozen && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-warning-line bg-warning-subtle p-4 text-sm text-warning-fg"
        >
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Withdrawals are frozen by {profile.withdrawals.frozen.byName || "Fowlex"}:{" "}
            {profile.withdrawals.frozen.reason}
          </span>
        </div>
      )}
      {profile?.habits && <HabitsSection habits={profile.habits} />}
      <Panel
        label="Lately"
        title="Lately"
        description="The last few things that happened. The Timeline tab has them all."
      >
        {events ? <Timeline events={toEvents(events.slice(0, 6))} /> : <DetailSkeleton />}
      </Panel>
    </>
  );
}

function InvoicesPanel({ invoices }: { invoices: BusinessProfile["invoices"] }) {
  return (
    <Panel label="Invoices" title="Invoices" description="Fowlex's invoices to this business." flush>
      {invoices.length ? (
        <ul className="divide-y divide-line">
          {invoices.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="block font-mono text-xs text-fg">{i.number}</span>
                <span className="block text-xs text-fg-subtle">
                  {i.planName} · {day(i.issuedAt)}
                </span>
              </span>
              <span className="num font-semibold text-fg">{formatNaira(i.totalKobo)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Receipt />}
          title="No invoices yet"
          description="One is issued for each payment to Fowlex."
        />
      )}
    </Panel>
  );
}

function PeopleTab({
  profile,
  businessId,
  onChange,
}: {
  profile: BusinessProfile;
  businessId: string;
  onChange: () => void;
}) {
  return (
    <>
      <Panel label="Farms" title="Farms" description="Each farm and its houses." flush>
        {profile.farms.length ? (
          <ul className="divide-y divide-line">
            {profile.farms.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="font-semibold text-fg">{f.name}</span>
                <span className="flex items-center gap-2 text-fg-muted">
                  {counted(f.houses, "house")}
                  {f.status !== "active" && <Badge>Closed</Badge>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Building2 />} title="No farms yet" description="Its owner adds them in setup." />
        )}
      </Panel>
      <Panel label="People" title="People" description="Everyone who works in it, and their role." flush>
        <ul className="divide-y divide-line">
          {profile.people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={p.name} size={32} src={p.photo} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-fg">{p.name}</span>
                  <span className="block truncate text-xs text-fg-subtle">{p.email}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge tone={p.role === "owner" ? "brand" : "neutral"}>{ROLE_LABELS[p.role as Role] ?? p.role}</Badge>
                {p.status !== "active" && <Badge tone="warning">Off</Badge>}
                {p.twoStep && <TwoStepReset businessId={businessId} person={p} onDone={onChange} />}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

function UsagePanel({ usage }: { usage: BusinessProfile["usage"] }) {
  return (
    <Panel label="Usage" title="Usage against its plan" description="What it has now, against what its plan allows.">
      <ul className="grid gap-4 sm:grid-cols-2">
        {usage.map((u) => {
          const share = u.limit ? Math.min(1, u.used / u.limit) : 0;
          const tone = !u.limit ? "bg-brand" : share >= 1 ? "bg-danger" : share >= 0.8 ? "bg-warning" : "bg-brand";
          return (
            <li key={u.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-fg">{u.label}</span>
                <span className="num text-fg-muted">
                  {u.used} of {u.limit ?? "unlimited"}
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-surface-muted"
                role="meter"
                aria-label={`${u.label}: ${u.used} of ${u.limit ?? "unlimited"}`}
                aria-valuemin={0}
                aria-valuemax={u.limit ?? u.used}
                aria-valuenow={u.used}
              >
                <div className={cn("h-full rounded-full", tone)} style={{ width: `${u.limit ? share * 100 : 4}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function WalletTab({
  profile,
  business,
  onFunded,
}: {
  profile: BusinessProfile;
  business: { id: string; name: string };
  onFunded: () => Promise<void>;
}) {
  const { wallet, withdrawals } = profile;
  const { can, why } = useConsole();
  const [funding, setFunding] = React.useState(false);
  return (
    <>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          disabled={!can("wallet.fund")}
          reason={why("wallet.fund") ?? undefined}
          onClick={() => setFunding(true)}
        >
          Fund the wallet
        </Button>
      </div>
      <FundBusinessSheet
        open={funding}
        business={business}
        onClose={() => setFunding(false)}
        onDone={async ({ amountKobo }) => {
          done(`${formatNaira(amountKobo)} added to ${business.name}'s wallet.`);
          await onFunded();
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Balance", wallet.balance],
          ["Set aside", wallet.held],
          ["Available", wallet.available],
        ].map(([label, kobo]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-xs text-fg-muted">{label}</p>
            <p className="num mt-1 text-xl font-extrabold text-fg-heading">{formatNaira(kobo as number)}</p>
          </div>
        ))}
      </div>
      <Panel label="Withdrawals" title="Withdrawals" description="How this business takes money out.">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-fg-muted">Bank account</dt>
            <dd className="text-fg">{withdrawals.bank ?? "None set"}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Finance may withdraw</dt>
            <dd className="text-fg">{withdrawals.financeMayWithdraw ? "Yes" : "No, owners only"}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Second owner approves above</dt>
            <dd className="text-fg">
              {withdrawals.approvalAboveKobo == null ? "Never needed" : formatNaira(withdrawals.approvalAboveKobo)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Freeze</dt>
            <dd className="text-fg">
              {withdrawals.frozen
                ? `Frozen ${day(withdrawals.frozen.at)} by ${withdrawals.frozen.byName}: ${withdrawals.frozen.reason}`
                : "Not frozen"}
            </dd>
          </div>
        </dl>
      </Panel>
      <Panel
        label="Wallet lines"
        title="Latest movements"
        description={`${wallet.mode === "live" ? "Live" : "Test"} money, newest first.`}
        flush
      >
        {wallet.lines.length ? (
          <ul className="divide-y divide-line">
            {wallet.lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-semibold capitalize text-fg">{l.purpose || l.category}</span>
                  <span className="block truncate font-mono text-xs text-fg-subtle">{l.reference}</span>
                </span>
                <span className="text-right">
                  <span
                    className={cn("num block font-semibold", l.direction === "credit" ? "text-success-fg" : "text-fg")}
                  >
                    {l.direction === "credit" ? "+" : "−"}
                    {formatNaira(l.amount)}
                  </span>
                  <span className="block text-xs text-fg-subtle">{l.status}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Wallet />}
            title="No movements yet"
            description="Payments in and withdrawals out show here."
          />
        )}
      </Panel>
    </>
  );
}

function SupportTab({
  profile,
  base,
  onNote,
}: {
  profile: BusinessProfile;
  base: string;
  onNote: () => Promise<void>;
}) {
  const { can, why } = useConsole();
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest(`${base}/notes`, "POST", { text });
      setText("");
      await onNote();
      done("Note added");
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Panel label="Support messages" title="Support messages" description="What it wrote to Fowlex." flush>
        {profile.support.length ? (
          <ul className="divide-y divide-line">
            {profile.support.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/support/${s.id}`}
                  className="focus-ring flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-surface-subtle"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-fg">{s.topic}</span>
                    <span className="block truncate text-xs text-fg-subtle">
                      {s.number} · {s.from} · {day(s.lastMessageAt)}
                    </span>
                  </span>
                  <Badge tone={s.status === "resolved" ? "neutral" : "info"}>{s.status.replace("_", " ")}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<NotebookPen />}
            title="No messages"
            description="Messages from the app's Help land here."
          />
        )}
      </Panel>
      <Panel
        label="Private notes"
        title="Private notes"
        description="Only Fowlex's staff see these. Each is kept, with who wrote it."
      >
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor="note" className="sr-only">
            A private note
          </label>
          <Textarea
            id="note"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What happened, what was agreed, what to watch"
          />
          {problem && <FormAlert title={problem} />}
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              loading={busy}
              disabled={!text.trim() || !can("notes.write")}
              reason={why("notes.write") ?? "Write the note first."}
            >
              Add note
            </Button>
          </div>
        </form>
        {profile.notes.length > 0 && (
          <ul className="mt-4 space-y-3">
            {profile.notes.map((n) => (
              <li key={n.id} className="rounded-lg bg-surface-subtle p-3 text-sm">
                <p className="whitespace-pre-wrap text-fg">{n.text}</p>
                <p className="mt-1 text-xs text-fg-subtle">
                  {n.byName} · {day(n.at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
