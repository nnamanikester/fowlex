"use client";

import * as React from "react";
import Link from "next/link";
import { Inbox, Search } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState, PageHeader, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { InboxRow } from "@/lib/help/support-admin";
import { STATUS_LABELS, type SupportStatus } from "@/lib/help/support-topics";
import { cn } from "@/lib/utils";

type Filter = SupportStatus | "all";
export const STATUS_TONES: Record<SupportStatus, "warning" | "success" | "neutral"> = {
  open: "warning",
  waiting: "success",
  resolved: "neutral",
};
const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * The Support inbox (support.reply): what businesses asked from the app's Help, open first, then
 * answered and waiting, then resolved. Each row says who, from which business and page, about
 * what, and the last words; it opens the conversation.
 */
export function SupportInbox() {
  const [rows, setRows] = React.useState<InboxRow[] | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [status, setStatus] = React.useState<Filter>("open");
  const [query, setQuery] = React.useState("");
  const [asked, setAsked] = React.useState("");

  // The words are sent a moment after typing stops.
  React.useEffect(() => {
    const t = setTimeout(() => setAsked(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);
  React.useEffect(() => {
    let live = true;
    const params = new URLSearchParams();
    if (status !== "all") params.set("status", status);
    if (asked) params.set("q", asked);
    authRequest<{ requests: InboxRow[] }>(`/api/support?${params}`, "GET")
      .then((r) => {
        if (!live) return;
        setRows(r.requests);
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [status, asked]);

  return (
    <>
      <PageHeader
        title="Support"
        description="Messages businesses send from Help in the app. Answer them here: the reply is emailed."
      />
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center">
        <Segmented
          label="Status"
          size="sm"
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: "Open" },
            { value: "waiting", label: "Answered" },
            { value: "resolved", label: "Resolved" },
            { value: "all", label: "All" },
          ]}
        />
        <div className="relative md:max-w-xs md:flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search messages"
            placeholder="Number, business, person or words"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>
      {failure && <FormAlert title={failure.message} />}
      {!rows && !failure && <p className="text-sm text-fg-muted">Loading the messages…</p>}
      {rows && (
        <Panel flush label="Messages">
          {rows.length === 0 ? (
            <EmptyState
              icon={<Inbox />}
              title={status === "open" && !asked ? "Nothing waiting" : "No messages match"}
              description={
                status === "open" && !asked ? "Every message has an answer." : "Try another status or other words."
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/support/${r.id}`}
                    className="focus-ring flex flex-col gap-1.5 px-5 py-3.5 transition-colors hover:bg-surface-subtle/70 md:flex-row md:items-start md:gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-fg-subtle">{r.number}</span>
                        <span className="font-semibold text-fg-heading">{r.businessName || "A business"}</span>
                        <Badge tone={STATUS_TONES[r.status]} dot>
                          {STATUS_LABELS[r.status]}
                        </Badge>
                      </div>
                      <p className="text-sm text-fg">
                        <span className="font-semibold">{r.topic}</span>
                        <span className="text-fg-subtle">
                          {" "}
                          · {r.name}, {r.role}
                          {r.plan ? ` · ${r.plan}` : ""}
                        </span>
                      </p>
                      <p
                        className={cn("truncate text-sm", r.lastFrom === "staff" ? "text-fg-subtle" : "text-fg-muted")}
                      >
                        {r.lastFrom === "staff" ? "You: " : ""}
                        {r.preview}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-3 text-xs text-fg-subtle md:flex-col md:items-end md:gap-1">
                      <span>{WHEN.format(new Date(r.lastMessageAt))}</span>
                      {r.page && <span className="font-mono">{r.page}</span>}
                      {r.assignee && <span>{r.assignee}</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </>
  );
}
