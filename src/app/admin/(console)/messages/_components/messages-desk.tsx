"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Megaphone, Plus, Sparkles } from "lucide-react";

import { STATE, VIEWS, when } from "./words";
import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { PageHeader } from "@/components/kit/page-header";
import { TableSkeleton } from "@/components/kit/skeletons";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { ServerPager } from "@/components/tables/server-pager";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { MessageRow } from "@/lib/messages/service";
import { cn } from "@/lib/utils";

type Desk = { rows: MessageRow[]; page: number; size: number; total: number; counts: Record<string, number> };
const SIZE = 25;
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "–");

/**
 * The Messages desk (the messages redo): drafts, scheduled, live and ended, with counts; each
 * message's kind, who it's for, when, and what people did (seen, clicked, emails opened); a row
 * opens the editor. New messages start from "New message".
 */
export function MessagesDesk() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const view = VIEWS.some((v) => v.id === params.get("view")) ? (params.get("view") as string) : "all";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const q = params.get("q") ?? "";
  const key = new URLSearchParams({ view, page: String(page), size: String(SIZE), ...(q && { q }) }).toString();
  const [loaded, setLoaded] = React.useState<{ key: string; data: Desk } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [search, setSearch] = React.useState(q);

  React.useEffect(() => {
    let live = true;
    authRequest<Desk>(`/api/announcements?${key}`, "GET")
      .then((data) => live && setLoaded({ key, data }))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key]);

  const go = React.useCallback(
    (next: Record<string, string | undefined>) => {
      const out = new URLSearchParams();
      for (const [k, v] of Object.entries({
        ...(view !== "all" && { view }),
        ...(page > 1 && { page: String(page) }),
        ...(q && { q }),
        ...next,
      }))
        if (v) out.set(k, v);
      router.replace(out.size ? `${path}?${out}` : path, { scroll: false });
    },
    [router, path, view, page, q],
  );
  React.useEffect(() => {
    if (search.trim() === q) return;
    const t = setTimeout(() => go({ q: search.trim() || undefined, page: undefined }), 300);
    return () => clearTimeout(t);
  }, [search, q, go]);

  const data = loaded?.data;
  const stale = !!loaded && loaded.key !== key;
  const columns: Column<MessageRow>[] = [
    {
      id: "title",
      header: "Message",
      cell: (r) => (
        <span className="flex min-w-0 items-start gap-2">
          {r.kind === "news" ? (
            <Sparkles className="mt-0.5 size-4 shrink-0 text-brand-fg" aria-label="What's new" />
          ) : (
            <Megaphone className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-label="Notice" />
          )}
          <span className="min-w-0">
            <span className="block font-semibold text-fg">{r.title}</span>
            <span className="block text-xs text-fg-muted">{r.audience}</span>
          </span>
        </span>
      ),
      sortValue: (r) => r.title,
      csv: (r) => r.title,
    },
    {
      id: "state",
      header: "State",
      cell: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>,
      sortValue: (r) => r.state,
      csv: (r) => r.state,
    },
    {
      id: "when",
      header: "When",
      cell: (r) => (
        <span className="text-sm text-fg-muted">
          {r.state === "draft"
            ? `Edited ${when(r.updatedAt)}`
            : `${when(r.startsAt)}${r.endsAt ? ` – ${when(r.endsAt)}` : ""}`}
        </span>
      ),
      sortValue: (r) => r.startsAt,
      csv: (r) => r.startsAt,
      hideBelow: "md",
    },
    {
      id: "seen",
      header: "Seen",
      cell: (r) => <span className="num">{r.stats.seen.toLocaleString("en-NG")}</span>,
      sortValue: (r) => r.stats.seen,
      csv: (r) => r.stats.seen,
      align: "right",
    },
    {
      id: "clicked",
      header: "Clicked",
      cell: (r) => <span className="num">{r.stats.clicked.toLocaleString("en-NG")}</span>,
      sortValue: (r) => r.stats.clicked,
      csv: (r) => r.stats.clicked,
      align: "right",
      hideBelow: "lg",
    },
    {
      id: "emails",
      header: "Emails opened",
      cell: (r) =>
        r.email ? (
          <span className="num">
            {r.stats.emailsOpened.toLocaleString("en-NG")}
            <span className="block text-xs text-fg-muted">
              of {r.stats.emailedTo.toLocaleString("en-NG")} · {pct(r.stats.emailsOpened, r.stats.emailedTo)}
            </span>
          </span>
        ) : (
          <span className="text-fg-subtle">Not emailed</span>
        ),
      sortValue: (r) => r.stats.emailsOpened,
      csv: (r) => r.stats.emailsOpened,
      align: "right",
      hideBelow: "lg",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description="What's new (slides with pictures, shown once) and notices (calm banners) for businesses, in the app and by email."
        actions={
          <LinkButton href="/messages/new">
            <Plus aria-hidden /> New message
          </LinkButton>
        }
      />
      <SavedViews
        storageKey="messages"
        current={view === "all" ? {} : { view }}
        onApply={(f) => go({ view: f.view, page: undefined })}
        views={VIEWS.map((v) => ({
          id: v.id,
          label: v.label,
          filters: (v.id === "all" ? {} : { view: v.id }) as Record<string, string>,
          count: data?.counts[v.id],
        }))}
      />
      {failure && <FormAlert title={failure.message} />}
      {!data && !failure ? (
        <TableSkeleton rows={6} columns={4} />
      ) : (
        data && (
          <div className={cn("space-y-3", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
            <DataTable
              label="Messages"
              rows={data.rows}
              columns={columns}
              getRowId={(r) => r.id}
              search={false}
              rowLabel={(r) => `Open ${r.title}`}
              onRowClick={(r) => router.push(`/messages/${r.id}`)}
              keyboard
              pageSize={SIZE}
              csv={{ filename: "fowlex-messages" }}
              toolbar={
                <label className="relative block min-w-0 flex-1 sm:max-w-xs">
                  <span className="sr-only">Search messages</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by title"
                    className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                  />
                </label>
              }
              empty={
                <EmptyState
                  icon={<Sparkles />}
                  title="No messages here"
                  description="Tell businesses what's new with slides and pictures, or put up a notice. Start with New message."
                />
              }
            />
            <ServerPager
              page={data.page}
              size={data.size}
              total={data.total}
              onPage={(p) => go({ page: p > 1 ? String(p) : undefined })}
            />
          </div>
        )
      )}
    </div>
  );
}
