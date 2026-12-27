"use client";

import { Mail } from "lucide-react";

import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { Panel } from "@/components/kit/panel";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress } from "@/components/tables/use-paged";

import { queryOf, when } from "./helpers";
import { Loading } from "./loading";
import { useOperations } from "./use-operations";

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
