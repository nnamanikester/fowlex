"use client";

import * as React from "react";
import { CircleCheck, Mail, RotateCw, Webhook } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { IdText } from "@/components/kit/id-text";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { TableSkeleton } from "@/components/kit/skeletons";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress } from "@/components/tables/use-paged";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { type FoundBusiness, useBusinessSearch } from "../../../_components/use-business-search";
import type { JobView } from "@/lib/operations/jobs";
import type { EmailView, Maintenance, RolloutRow, WebhookView } from "@/lib/operations/service";
import type { Paged } from "@/lib/paging";
import { FEATURE_KEYS, FEATURES } from "@/lib/plans/features";
import { counted } from "@/lib/words";

type State = {
  jobs: JobView[];
  webhooks: Paged<WebhookView>;
  email: { emails: Paged<EmailView>; lastMonth: { sent: number; bounced: number; complained: number; failed: number } };
  maintenance: Maintenance;
};

/** The query for one list's filter and page, as the address has them (page 1 left out). */
const queryOf = (pairs: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(pairs).filter((p): p is [string, string | number] => !!p[1] && p[1] !== 1) as [string, string][],
  ).toString();

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

/** The page's state from /api/operations, loaded again on `reload()`. */
function useOperations(query = "") {
  const [state, setState] = React.useState<State | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    authRequest<State>(`/api/operations${query ? `?${query}` : ""}`, "GET")
      .then((s) => {
        if (!live) return;
        setState(s);
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [query, turn]);
  return { state, failure, reload: () => setTurn((t) => t + 1) };
}

function Loading({ failure }: { failure: AuthError | null }) {
  return failure ? <FormAlert title={failure.message} /> : <TableSkeleton rows={6} columns={4} />;
}

// ---------------------------------------------------------------------------------------------

/** Every scheduled job: when it runs, how its last run went, its last failure, and Run now. */
export function JobsPanel({ canRun }: { canRun: boolean }) {
  const { state, failure, reload } = useOperations();
  const [running, setRunning] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  if (!state) return <Loading failure={failure} />;
  const run = async (job: JobView) => {
    setRunning(job.key);
    setProblem(null);
    try {
      await authRequest(`/api/operations/jobs/${job.key}`, "POST");
      done(`${job.label}: done`);
    } catch (e) {
      setProblem(`${job.label}: ${(e as AuthError).message}`);
    } finally {
      setRunning(null);
      reload();
    }
  };
  return (
    <Panel
      label="Scheduled jobs"
      title="Scheduled jobs"
      description="What runs by itself, when, and how it last went. Each is safe to run again: nothing is charged or sent twice."
      flush
    >
      {problem && (
        <div className="px-5 pt-4">
          <FormAlert title={problem} />
        </div>
      )}
      <ul className="divide-y divide-line">
        {state.jobs.map((job) => (
          <li key={job.key} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 text-sm">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-fg">{job.label}</span>
                {job.last?.ok === false ? (
                  <Badge tone="danger">Failed</Badge>
                ) : job.last?.ok ? (
                  <Badge tone="success">Went through</Badge>
                ) : job.last ? (
                  <Badge tone="info">Running</Badge>
                ) : (
                  <Badge tone="neutral">Not run yet</Badge>
                )}
              </span>
              <span className="block text-fg-muted">
                {job.schedule}
                {job.last &&
                  ` · last ${when(job.last.at)}${job.last.seconds != null ? ` in ${job.last.seconds}s` : ""}${
                    job.last.trigger === "console" ? ` by ${job.last.byName}` : ""
                  }`}
              </span>
              {job.last?.ok === false && <span className="block text-danger-fg">{job.last.error}</span>}
              {job.last?.continues && (
                <span className="block text-fg-muted">
                  Not finished in its time: it carries on from where it stopped in a follow-up run.
                </span>
              )}
              {job.last?.ok !== false && job.lastFailure && (
                <span className="block text-fg-muted">
                  Last failed {when(job.lastFailure.at)}: {job.lastFailure.error}
                </span>
              )}
              {job.failures > 1 && (
                <span className="block text-fg-muted">{counted(job.failures, "failure")} in its last 30 runs.</span>
              )}
            </span>
            {canRun && (
              <Button
                variant="secondary"
                size="sm"
                loading={running === job.key}
                disabled={!!running && running !== job.key}
                onClick={() => run(job)}
                aria-label={`Run ${job.label} now`}
              >
                <RotateCw aria-hidden />
                Run now
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------

const WEBHOOK_TONES: Record<WebhookView["state"], BadgeTone> = {
  handled: "success",
  failed: "danger",
  waiting: "warning",
};

/** Paystack's events as they came; the ones that failed or never finished can be replayed. */
export function WebhooksPanel({ canRun }: { canRun: boolean }) {
  const { params, go } = useAddress();
  const only = params.get("webhooks") === "failed" ? "failed" : "";
  const page = pageIn(params, "webhooksPage");
  const { state, failure, reload } = useOperations(queryOf({ webhooks: only, webhooksPage: page }));
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  if (!state) return <Loading failure={failure} />;
  const replay = async (w: WebhookView) => {
    setBusy(w.id);
    setProblem(null);
    try {
      await authRequest(`/api/operations/webhooks/${w.id}`, "POST");
      done("Replayed: it went through");
    } catch (e) {
      setProblem((e as AuthError).message);
    } finally {
      setBusy(null);
      reload();
    }
  };
  return (
    <Panel
      label="Paystack webhooks"
      title="Paystack webhooks"
      description="Each event Paystack sent, newest first. Replaying one that failed confirms it with Paystack and records each payment once."
      actions={
        <FilterMenu
          label="Show"
          value={only}
          options={[{ value: "failed", label: "Failed or waiting" }]}
          onChange={(next) => go({ webhooks: next, webhooksPage: undefined })}
        />
      }
      footer={
        state.webhooks.total > state.webhooks.size && (
          <ServerPager
            page={state.webhooks.page}
            size={state.webhooks.size}
            total={state.webhooks.total}
            onPage={(p) => go({ webhooksPage: p })}
          />
        )
      }
      flush
    >
      {problem && (
        <div className="px-5 pt-4">
          <FormAlert title={problem} />
        </div>
      )}
      {state.webhooks.rows.length ? (
        <ul className="divide-y divide-line">
          {state.webhooks.rows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg">{w.event || "Unnamed event"}</span>
                  <Badge tone={WEBHOOK_TONES[w.state]}>
                    {w.state === "handled" ? "Handled" : w.state === "failed" ? "Failed" : "Waiting"}
                  </Badge>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-fg-muted">
                  {w.reference && <IdText value={w.reference} />}
                  <span>{when(w.at)}</span>
                </span>
                {w.error && <span className="block text-danger-fg">{w.error}</span>}
              </span>
              {canRun && w.state !== "handled" && (
                <Button variant="secondary" size="sm" loading={busy === w.id} onClick={() => replay(w)}>
                  <RotateCw aria-hidden />
                  Replay
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={only ? <CircleCheck /> : <Webhook />}
          title={only ? "Nothing to replay" : "No events yet"}
          description={
            only
              ? "Every event Paystack sent went through."
              : "Paystack's events (payments, transfers) show here as they arrive."
          }
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------

const EMAIL_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  outbox: { label: "Not sent (no key)", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  delivered: { label: "Delivered", tone: "success" },
  bounced: { label: "Bounced", tone: "danger" },
  complained: { label: "Marked as spam", tone: "warning" },
  failed: { label: "Refused", tone: "danger" },
};

/** Each email sent and how it went, with the month's bounces and refusals counted. */
export function EmailPanel() {
  const { params, go } = useAddress();
  const status = params.get("email") ?? "";
  const page = pageIn(params, "emailsPage");
  const { state, failure } = useOperations(queryOf({ email: status, emailsPage: page }));
  if (!state) return <Loading failure={failure} />;
  const { lastMonth, emails } = state.email;
  const figures = [
    { label: "Sent", n: lastMonth.sent },
    { label: "Bounced", n: lastMonth.bounced, bad: lastMonth.bounced > 0 },
    { label: "Marked as spam", n: lastMonth.complained, bad: lastMonth.complained > 0 },
    { label: "Refused by Resend", n: lastMonth.failed, bad: lastMonth.failed > 0 },
  ];
  return (
    <div className="space-y-6">
      <section aria-label="Last 30 days" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map((f) => (
          <div key={f.label} className="rounded-xl border border-line bg-surface px-4 py-3">
            <p className="text-xs text-fg-muted">{f.label}, last 30 days</p>
            <p className={`num text-xl font-bold ${f.bad ? "text-danger-fg" : "text-fg-heading"}`}>
              {f.n.toLocaleString("en-NG")}
            </p>
          </div>
        ))}
      </section>
      <Panel
        label="Emails"
        title="Emails"
        description="Every email Fowlex sent in the last 90 days, newest first, and what Resend reported. Bodies aren't kept."
        actions={
          <FilterMenu
            label="Status"
            value={status}
            options={Object.entries(EMAIL_STATUS).map(([value, s]) => ({ value, label: s.label }))}
            onChange={(next) => go({ email: next, emailsPage: undefined })}
          />
        }
        footer={
          emails.total > emails.size && (
            <ServerPager
              page={emails.page}
              size={emails.size}
              total={emails.total}
              onPage={(p) => go({ emailsPage: p })}
            />
          )
        }
        flush
      >
        {emails.rows.length ? (
          <ul className="divide-y divide-line">
            {emails.rows.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-fg">{e.subject || "No subject"}</span>
                  <span className="block truncate text-fg-muted">
                    {e.to} · {when(e.at)}
                  </span>
                  {e.error && <span className="block text-danger-fg">{e.error}</span>}
                </span>
                <Badge tone={EMAIL_STATUS[e.status]?.tone ?? "neutral"}>
                  {EMAIL_STATUS[e.status]?.label ?? e.status}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Mail />}
            title={status ? "None like that" : "No emails yet"}
            description="Every email Fowlex sends shows here, with how it went."
          />
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

/** The maintenance notice across the app: up, with until when, or down. */
export function MaintenancePanel({ canRun }: { canRun: boolean }) {
  const { state, failure, reload } = useOperations();
  const [message, setMessage] = React.useState("");
  const [until, setUntil] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  if (!state) return <Loading failure={failure} />;
  const m = state.maintenance;
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest("/api/operations/maintenance", "PATCH", body);
      setMessage("");
      setUntil("");
      reload();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      label="Maintenance notice"
      title="Maintenance notice"
      description="A line across the top of the app for every business, while Fowlex works on something."
    >
      {m ? (
        <div className="space-y-3">
          <p className="rounded-lg border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-warning-fg">
            {m.message}
          </p>
          <p className="text-sm text-fg-muted">
            Up since {when(m.at)} by {m.byName}, {m.until ? `until ${when(m.until)}` : "until taken down"}.
          </p>
          {problem && <FormAlert title={problem.message} />}
          {canRun && (
            <Button variant="secondary" loading={busy} onClick={() => save({ off: true })}>
              Take it down
            </Button>
          )}
        </div>
      ) : canRun ? (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save({ message, until: until ? new Date(until).toISOString() : "" });
          }}
        >
          {problem && !problem.field && <FormAlert title={problem.message} />}
          <Field
            id="maintenance-message"
            label="What businesses see"
            hint="One calm line: what's happening, and what still works."
            error={problem?.field === "message" ? problem.message : null}
          >
            {(a11y) => (
              <Input
                {...a11y}
                maxLength={300}
                placeholder="Payments may be slow for an hour. Everything you record is saved."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            )}
          </Field>
          <Field
            id="maintenance-until"
            label="Until (optional)"
            hint="Lagos time. Left empty, it stays until taken down."
            error={problem?.field === "until" ? problem.message : null}
          >
            {(a11y) => (
              <Input {...a11y} type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
            )}
          </Field>
          <Button type="submit" loading={busy}>
            Put it up
          </Button>
        </form>
      ) : (
        <p className="text-sm text-fg-muted">No notice is up.</p>
      )}
    </Panel>
  );
}

const ROLLOUT_FEATURES = FEATURE_KEYS.filter((k) => !FEATURES[k].core);
type Found = FoundBusiness;

/** A feature tried with some businesses first: who has it beyond their plan, adding and taking out. */
export function RolloutPanel({ canRun }: { canRun: boolean }) {
  const [key, setKey] = React.useState<string>(ROLLOUT_FEATURES[0]);
  const [loaded, setLoaded] = React.useState<{ key: string; rows: RolloutRow[] } | null>(null);
  const rows = loaded?.key === key ? loaded.rows : null;
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [q, setQ] = React.useState("");
  const [chosen, setChosen] = React.useState<Found[]>([]);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<{ businesses: RolloutRow[] }>(`/api/operations/rollouts/${key}`, "GET")
      .then((r) => live && setLoaded({ key, rows: r.businesses }))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key]);

  const found = useBusinessSearch(q);

  const change = async (method: "POST" | "DELETE", body: Record<string, unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await authRequest<{ businesses: RolloutRow[] }>(`/api/operations/rollouts/${key}`, method, body);
      setLoaded({ key, rows: r.businesses });
      setChosen([]);
      setReason("");
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Try a feature with some businesses first"
      title="Try a feature with some businesses first"
      description="Switched on for the businesses chosen, whatever their plan; each change is kept with its reason."
      actions={
        <FilterMenu
          label="Feature"
          value={key}
          options={ROLLOUT_FEATURES.map((k) => ({ value: k, label: FEATURES[k].label }))}
          onChange={(v) => v && setKey(v)}
        />
      }
    >
      <div className="space-y-5">
        {failure && <FormAlert title={failure.message} />}
        {problem && !problem.field && <FormAlert title={problem.message} />}
        {!rows ? (
          !failure && <TableSkeleton rows={2} columns={2} />
        ) : rows.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {rows.map((r) => (
              <li key={r.businessId} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{r.name || "A business"}</span>
                  <span className="block text-fg-muted">
                    {r.reason} · {r.byName || "Fowlex"}
                    {r.endsAt ? ` · until ${when(r.endsAt)}` : ""}
                  </span>
                </span>
                {canRun && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || reason.trim().length < 10}
                    title={reason.trim().length < 10 ? "Say why below first" : undefined}
                    onClick={() => change("DELETE", { businessId: r.businessId, reason })}
                    aria-label={`Take ${r.name} out`}
                  >
                    Take out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">
            {FEATURES[key as keyof typeof FEATURES].label} isn&apos;t on for any business beyond its plan.
          </p>
        )}
        {canRun && (
          <div className="space-y-3 border-t border-line pt-4">
            <Field id="rollout-find" label="Add businesses" hint="Find by name, owner or email.">
              {(a11y) => (
                <Input
                  {...a11y}
                  type="search"
                  placeholder="Harbour Birds"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              )}
            </Field>
            {found.length > 0 && (
              <ul aria-label="Businesses found" className="flex flex-wrap gap-2">
                {found
                  .filter((f) => !chosen.some((c) => c.id === f.id))
                  .map((f) => (
                    <li key={f.id}>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setChosen((c) => [...c, f]);
                          // The button goes once chosen: keep the place on the search.
                          document.getElementById("rollout-find")?.focus();
                        }}
                      >
                        + {f.name}
                      </Button>
                    </li>
                  ))}
              </ul>
            )}
            {chosen.length > 0 && (
              <p className="text-sm text-fg">
                Adding: {chosen.map((c) => c.name).join(", ")}{" "}
                <button type="button" className="text-brand-fg underline" onClick={() => setChosen([])}>
                  clear
                </button>
              </p>
            )}
            <Field
              id="rollout-reason"
              label="Why"
              hint="At least 10 characters; kept with each change."
              error={problem?.field === "reason" ? problem.message : null}
            >
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
            <Button
              loading={busy}
              disabled={!chosen.length}
              onClick={() => change("POST", { businessIds: chosen.map((c) => c.id), reason })}
            >
              Switch it on for {chosen.length ? counted(chosen.length, "business", "businesses") : "them"}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
