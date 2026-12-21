"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Inbox, Search } from "lucide-react";

import { MacrosManager } from "./macros-manager";
import { type Macro, type TicketCommands, TicketView } from "./ticket-view";
import { PriorityDot, QUEUES, shortAgo, SlaChip, useNow } from "./words";
import { FormAlert } from "@/components/auth";
import { PageTabs } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { PageHeader } from "@/components/kit/page-header";
import { TableSkeleton } from "@/components/kit/skeletons";
import { ServerPager } from "@/components/tables/server-pager";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { slaOf, type SlaTargets } from "@/lib/help/sla";
import { PRIORITY_LABELS, SUPPORT_PRIORITIES } from "@/lib/help/support-topics";
import type { DeskTicket } from "@/lib/help/support-desk";
import { cn } from "@/lib/utils";

type Desk = {
  rows: DeskTicket[];
  page: number;
  size: number;
  total: number;
  counts: Record<string, number>;
  tags: string[];
  targets: SlaTargets;
  strip: { open: number; late: number; dueSoon: number; unassigned: number; resolvedToday: number };
};
const TABS = [
  { id: "inbox", label: "Inbox" },
  { id: "replies", label: "Saved replies" },
];
const SIZE = 50;
/** Wide enough to keep the list and the message side by side. */
const WIDE = "(min-width: 1280px)";

function useWide() {
  return React.useSyncExternalStore(
    (on) => {
      const m = window.matchMedia?.(WIDE);
      m?.addEventListener?.("change", on);
      return () => m?.removeEventListener?.("change", on);
    },
    () => !!window.matchMedia?.(WIDE)?.matches,
    () => false,
  );
}

/** Typing in a box: the inbox's keys stay out of the way. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * The Support inbox (the support redo), Front-like: queues with counts down the side, the messages
 * in a queue in the order they're due (each with its timer, priority, tags, who's on it, unread in
 * bold), and one open beside them with the business. Keys: j and k move, Enter opens, r replies,
 * n writes a note, e resolves, a takes it, / searches, Escape closes. Saved replies have their tab.
 */
export function SupportDesk() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "replies" ? "replies" : "inbox";
  const queue = QUEUES.some((q) => q.id === params.get("queue")) ? (params.get("queue") as string) : "open";
  const q = params.get("q") ?? "";
  const priority = params.get("priority") ?? "";
  const tag = params.get("tag") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const open = params.get("open");
  const key = new URLSearchParams({
    queue,
    ...(q && { q }),
    ...(priority && { priority }),
    ...(tag && { tag }),
    page: String(page),
    size: String(SIZE),
  }).toString();
  const [loaded, setLoaded] = React.useState<{ key: string; data: Desk } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [macros, setMacros] = React.useState<Macro[]>([]);
  const [turn, setTurn] = React.useState(0);
  const [search, setSearch] = React.useState(q);
  const [cursor, setCursor] = React.useState(0);
  const commands = React.useRef<TicketCommands | null>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const wide = useWide();
  const now = useNow();

  React.useEffect(() => {
    let live = true;
    authRequest<Desk>(`/api/support?${key}`, "GET")
      .then((data) => {
        if (!live) return;
        setLoaded({ key, data });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key, turn]);
  React.useEffect(() => {
    let live = true;
    // The reply's picker: the 50 most used (the Saved replies tab pages through them all).
    authRequest<{ rows: Macro[] }>("/api/support/macros?size=50", "GET")
      .then((r) => live && setMacros(r.rows))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [turn]);

  const go = React.useCallback(
    (next: Record<string, string | undefined>) => {
      const out = new URLSearchParams();
      const base: Record<string, string | undefined> = {
        ...(tab !== "inbox" && { tab }),
        ...(queue !== "open" && { queue }),
        ...(q && { q }),
        ...(priority && { priority }),
        ...(tag && { tag }),
        ...(page > 1 && { page: String(page) }),
        ...(open && { open }),
      };
      for (const [k, v] of Object.entries({ ...base, ...next })) if (v) out.set(k, v);
      router.replace(out.size ? `${path}?${out}` : path, { scroll: false });
    },
    [router, path, tab, queue, q, priority, tag, page, open],
  );
  // The search asks the server a moment after typing stops.
  React.useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => go({ q: search.trim() || undefined, page: undefined }), 300);
    return () => clearTimeout(timer);
  }, [search, q, go]);

  const data = loaded?.data;
  const rows = React.useMemo(() => data?.rows ?? [], [data]);
  const refresh = React.useCallback(() => setTurn((t) => t + 1), []);

  // The inbox's keys.
  React.useEffect(() => {
    if (tab !== "inbox") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const at = Math.max(
        0,
        rows.findIndex((r) => r.id === open),
      );
      const move = (i: number) => {
        const r = rows[Math.min(rows.length - 1, Math.max(0, i))];
        if (!r) return;
        setCursor(rows.indexOf(r));
        go({ open: r.id });
      };
      if (e.key === "j") move(open ? at + 1 : cursor);
      else if (e.key === "k") move(open ? at - 1 : cursor);
      else if (e.key === "Enter" && !open && rows[cursor]) go({ open: rows[cursor].id });
      else if (e.key === "/") searchRef.current?.focus();
      else if (e.key === "Escape" && open) go({ open: undefined });
      else if (open && commands.current && "rnea".includes(e.key)) {
        if (e.key === "r") commands.current.reply();
        if (e.key === "n") commands.current.note();
        if (e.key === "e") commands.current.resolve();
        if (e.key === "a") commands.current.assignMe();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, rows, open, cursor, go]);

  const ticket = open ? (
    <TicketView
      id={open}
      macros={macros}
      commandsRef={commands}
      onChanged={refresh}
      // In the phone's sheet, the sheet's own close is enough.
      onClose={wide ? () => go({ open: undefined }) : undefined}
    />
  ) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Support"
        description="Messages businesses send from the app's Help, answered by email and in their app. Due first."
      />
      {data && (
        <ul aria-label="At a glance" className="flex flex-wrap gap-2 text-sm">
          {[
            { label: "Open", n: data.strip.open, tone: "" },
            {
              label: "Late",
              n: data.strip.late,
              tone: data.strip.late ? "border-danger/40 bg-danger-subtle text-danger-fg" : "",
            },
            {
              label: "Due within the hour",
              n: data.strip.dueSoon,
              tone: data.strip.dueSoon ? "border-warning/40 bg-warning-subtle text-warning-fg" : "",
            },
            { label: "Unassigned", n: data.strip.unassigned, tone: "" },
            { label: "Resolved today", n: data.strip.resolvedToday, tone: "" },
          ].map((s) => (
            <li
              key={s.label}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1",
                s.tone,
              )}
            >
              <span className="num font-bold">{s.n}</span> {s.label}
            </li>
          ))}
        </ul>
      )}
      <PageTabs tabs={TABS} tab={tab} path="/support" />

      {tab === "replies" ? (
        <MacrosManager onChanged={refresh} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <nav
            aria-label="Queues"
            className="flex gap-1 overflow-x-auto border-b border-line bg-surface-subtle/60 p-1.5 [scrollbar-width:none]"
          >
            {QUEUES.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-current={queue === x.id ? "page" : undefined}
                onClick={() => go({ queue: x.id === "open" ? undefined : x.id, page: undefined, open: undefined })}
                className={cn(
                  "focus-ring flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm",
                  queue === x.id
                    ? "bg-surface font-semibold text-fg-heading shadow-button"
                    : "text-fg-muted hover:bg-surface hover:text-fg",
                )}
              >
                {x.label}
                <span
                  className={cn(
                    "num rounded-full px-1.5 text-xs",
                    queue === x.id ? "bg-brand-subtle text-brand-fg" : "bg-surface-muted",
                  )}
                >
                  {data?.counts[x.id] ?? ""}
                </span>
              </button>
            ))}
          </nav>
          <div className="flex min-h-[70vh] flex-col xl:h-[calc(100vh-17rem)] xl:flex-row">
            <section
              aria-label="Messages"
              className={cn(
                "flex min-h-0 flex-col border-line xl:w-[22rem] xl:shrink-0 xl:border-r",
                wide && open ? "" : "flex-1 xl:flex-none",
              )}
            >
              <div className="space-y-2 border-b border-line p-3">
                <label className="relative block">
                  <span className="sr-only">Search messages</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                    aria-hidden
                  />
                  <input
                    ref={searchRef}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search number, business, person, words  /"
                    className="focus-ring h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <FilterMenu
                    label="Priority"
                    value={priority}
                    options={SUPPORT_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))}
                    onChange={(v) => go({ priority: v || undefined, page: undefined })}
                  />
                  {(data?.tags.length ?? 0) > 0 && (
                    <FilterMenu
                      label="Tag"
                      value={tag}
                      options={data!.tags.map((t) => ({ value: t, label: t }))}
                      onChange={(v) => go({ tag: v || undefined, page: undefined })}
                    />
                  )}
                </div>
              </div>
              {failure && <FormAlert title={failure.message} />}
              {!data && !failure ? (
                <div className="p-3">
                  <TableSkeleton rows={8} columns={2} />
                </div>
              ) : data && !rows.length ? (
                <EmptyState
                  icon={<Inbox />}
                  title={queue === "mine" ? "Nothing on you" : "Nothing here"}
                  description={
                    queue === "open" || queue === "unassigned"
                      ? "Every message is answered. New ones show here, due first."
                      : "Messages in this queue show here."
                  }
                />
              ) : (
                <ol aria-label="Messages in this queue" className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
                  {rows.map((r, i) => {
                    // The timer, counting down as the page stays open.
                    const sla = data
                      ? slaOf(
                          { priority: r.priority, awaitingSince: r.awaitingSince, status: r.status },
                          data.targets,
                          new Date(now),
                        )
                      : r.sla;
                    return (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setCursor(i);
                            go({ open: r.id });
                          }}
                          aria-current={open === r.id ? "true" : undefined}
                          aria-label={`${r.unread ? "Unread: " : ""}${r.name}, ${r.businessName}: ${r.topic}`}
                          className={cn(
                            "focus-ring block w-full px-3 py-3 text-left",
                            open === r.id
                              ? "bg-brand-subtle/60"
                              : i === cursor && !open
                                ? "bg-surface-subtle"
                                : "hover:bg-surface-subtle",
                          )}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                "flex min-w-0 items-center gap-2 text-sm",
                                r.unread ? "font-bold text-fg-heading" : "text-fg",
                              )}
                            >
                              {r.unread && <span aria-hidden className="size-2 shrink-0 rounded-full bg-brand" />}
                              <span className="truncate">{r.name}</span>
                              <span className="truncate font-normal text-fg-subtle">{r.businessName}</span>
                            </span>
                            <span className="shrink-0 text-xs text-fg-subtle">{shortAgo(r.lastMessageAt, now)}</span>
                          </span>
                          <span
                            className={cn(
                              "mt-0.5 block truncate text-sm",
                              r.unread ? "font-semibold text-fg" : "text-fg-muted",
                            )}
                          >
                            {r.topic}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-fg-muted">
                            {r.lastFrom === "staff" ? "You: " : ""}
                            {r.preview}
                          </span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
                            <SlaChip sla={sla} />
                            {r.priority !== "normal" && <PriorityDot priority={r.priority} />}
                            {r.tags.map((t) => (
                              <span key={t} className="rounded-full bg-surface-muted px-1.5 py-0.5">
                                {t}
                              </span>
                            ))}
                            <span className="ml-auto">{r.assignee ? r.assignee.name : "Unassigned"}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
              {data && (
                <div className="border-t border-line p-2 empty:hidden">
                  <ServerPager
                    page={data.page}
                    size={data.size}
                    total={data.total}
                    onPage={(p) => go({ page: p > 1 ? String(p) : undefined })}
                  />
                </div>
              )}
            </section>

            {wide && (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {ticket ?? (
                  <div className="grid flex-1 place-items-center p-8 text-center text-sm text-fg-muted">
                    <div className="space-y-2">
                      <Inbox className="mx-auto size-8 text-fg-subtle" aria-hidden />
                      <p className="font-semibold text-fg">Choose a message</p>
                      <p>
                        <kbd>j</kbd> and <kbd>k</kbd> move, <kbd>r</kbd> replies, <kbd>n</kbd> adds a note, <kbd>e</kbd>{" "}
                        resolves, <kbd>a</kbd> takes it.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {!wide && tab === "inbox" && (
        <Sheet open={!!open} onClose={() => go({ open: undefined })} title="Message">
          {ticket}
        </Sheet>
      )}
    </div>
  );
}
