"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ScrollText, X } from "lucide-react";

import { useBusinessSearch } from "../../../_components/use-business-search";
import { FormAlert } from "@/components/auth";
import { CopyButton, DateRangePicker, EmptyState, FilterMenu } from "@/components/kit";
import { TableSkeleton } from "@/components/kit/skeletons";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { ServerPager } from "@/components/tables/server-pager";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type { AuditDetail, AuditRow } from "@/lib/admin/audit-search";
import { auditSentence, deviceOf, recordPage, typeWords } from "@/lib/admin/audit-words";
import { actionLabel, LOGGED_ACTIONS, type LoggedAction } from "@/lib/admin/labels";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { presetRange } from "@/lib/dates";
import { useToday } from "@/lib/use-today";
import { cn } from "@/lib/utils";

type Staff = { id: string; name: string; email: string };
type Counts = Record<"all" | "changes" | "sign_ins" | "risky", number>;
type Answer = {
  rows: AuditRow[];
  total: number;
  size: number;
  page: number;
  next: string | null;
  counts: Counts;
  staff: Staff[];
};

const SIZE = 50;
const VIEWS = [
  { id: "all", label: "Everything" },
  { id: "changes", label: "Changes" },
  { id: "sign_ins", label: "Sign-ins" },
  { id: "risky", label: "Risky" },
] as const;
/** What the address may filter by; the page and cursor are kept apart. */
const FILTERS = ["view", "admin", "action", "business", "type", "record", "request", "q", "from", "to"] as const;

export const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(
    new Date(iso),
  );

const COLUMNS: Column<AuditRow>[] = [
  {
    id: "at",
    header: "When",
    cell: (r) => <span className="whitespace-nowrap text-fg-muted">{when(r.at)}</span>,
    csv: (r) => r.at,
  },
  {
    id: "what",
    header: "What happened",
    cell: (r) => (
      <span className="block min-w-0">
        <span className="block text-fg">{auditSentence(r)}</span>
        {r.reason && <span className="block truncate text-xs text-fg-muted">“{r.reason}”</span>}
      </span>
    ),
    csv: (r) => auditSentence(r),
  },
  {
    id: "record",
    header: "Record",
    cell: (r) =>
      r.target.type ? (
        <span className="text-fg-muted">
          {typeWords(r.target.type)}
          {r.target.id && <code className="ml-1 font-mono text-xs">{r.target.id}</code>}
        </span>
      ) : (
        "—"
      ),
    csv: (r) => [r.target.type, r.target.id].filter(Boolean).join(" "),
    hideBelow: "lg",
  },
  { id: "reason", header: "Reason", cell: (r) => r.reason || "—", csv: (r) => r.reason, defaultHidden: true },
  {
    id: "from",
    header: "From",
    cell: (r) => (
      <span className="text-xs text-fg-muted">{[deviceOf(r.userAgent), r.ip].filter(Boolean).join(" · ") || "—"}</span>
    ),
    csv: (r) => [r.ip, r.userAgent].filter(Boolean).join(" "),
    hideBelow: "md",
  },
];

/**
 * The admin audit log (7.12): every change Fowlex's staff made in the console and every sign-in,
 * in words, newest first, a page at a time from the server. Views with counts; filters by person,
 * action, business, record, request and days, and a search, all kept in the address so a trace
 * can be shared. A row opens its panel: the reason, the values before and after side by side,
 * where it came from, and links to everything else about the same person, business, record and
 * request.
 */
export function AuditLog() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const today = useToday();
  const filters = Object.fromEntries(
    FILTERS.map((k) => [k, params.get(k)?.trim() ?? ""]).filter(([, v]) => v),
  ) as Partial<Record<(typeof FILTERS)[number], string>>;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const cursor = params.get("cursor") ?? "";
  const key = new URLSearchParams({
    ...filters,
    size: String(SIZE),
    ...(cursor ? { cursor } : page > 1 && { page: String(page) }),
  }).toString();

  const [loaded, setLoaded] = React.useState<{ key: string; answer: Answer } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [search, setSearch] = React.useState(filters.q ?? "");
  const [open, setOpen] = React.useState<AuditRow | null>(null);
  // The cursor each page opened with, so Previous goes back exactly; a page opened from a link
  // without one is asked for by its number.
  const cursors = React.useRef(new Map<number, string>());

  React.useEffect(() => {
    let live = true;
    authRequest<Answer>(`/api/audit?${key}`, "GET")
      .then((answer) => {
        if (!live) return;
        setLoaded({ key, answer });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key]);

  /** Moves the address: changed filters start again from the first page. */
  const go = React.useCallback(
    (next: Record<string, string | undefined>, { keepPage = false } = {}) => {
      const out = new URLSearchParams();
      const merged: Record<string, string | undefined> = {
        ...filters,
        ...(keepPage && { page: page > 1 ? String(page) : undefined, cursor: cursor || undefined }),
        ...next,
      };
      for (const [k, v] of Object.entries(merged)) if (v) out.set(k, v);
      if (!keepPage) cursors.current.clear();
      router.replace(out.size ? `${path}?${out}` : path, { scroll: false });
    },
    [filters, page, cursor, router, path],
  );
  React.useEffect(() => {
    if (search.trim() === (filters.q ?? "")) return;
    const t = setTimeout(() => go({ q: search.trim() || undefined }), 300);
    return () => clearTimeout(t);
  }, [search, filters.q, go]);

  const answer = loaded?.answer ?? null;
  const stale = Boolean(answer && loaded!.key !== key);
  const turn = (to: number) => {
    if (!answer) return;
    if (to === page + 1 && answer.next) cursors.current.set(to, answer.next);
    const at = to > 1 ? cursors.current.get(to) : undefined;
    go({ page: to > 1 ? String(to) : undefined, cursor: at }, { keepPage: true });
  };
  const range = filters.from && filters.to ? { from: filters.from, to: filters.to } : null;
  const businessName = filters.business
    ? (answer?.rows.find((r) => r.target.businessId === filters.business)?.target.businessName ?? "That business")
    : null;
  const chips = [
    filters.business && { key: "business", label: `Business: ${businessName}` },
    filters.type && {
      key: "type",
      label: `Record: ${typeWords(filters.type)}${filters.record ? ` ${filters.record}` : ""}`,
      also: "record",
    },
    !filters.type && filters.record && { key: "record", label: `Record: ${filters.record}` },
    filters.request && { key: "request", label: `One action: ${filters.request.slice(0, 8)}…` },
  ].filter(Boolean) as { key: string; label: string; also?: string }[];

  return (
    <div className="space-y-4">
      <SavedViews
        storageKey="audit"
        current={Object.fromEntries(Object.entries(filters).filter(([k]) => k !== "view" || filters.view !== "all"))}
        onApply={(f) => go({ ...Object.fromEntries(FILTERS.map((k) => [k, undefined])), ...f })}
        views={VIEWS.map((v) => ({
          id: v.id,
          label: v.label,
          filters: (v.id === "all" ? {} : { view: v.id }) as Record<string, string>,
          count: answer?.counts[v.id],
        }))}
      />
      <div className="flex flex-wrap items-center gap-2">
        {range ? (
          <>
            <DateRangePicker value={range} onChange={(r) => go({ from: r.from, to: r.to })} />
            <Button size="sm" variant="ghost" onClick={() => go({ from: undefined, to: undefined })}>
              Any day
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={!today}
            aria-label="Days: any day"
            onClick={() => {
              const r = presetRange("last-30", today!);
              go({ from: r.from, to: r.to });
            }}
          >
            <CalendarDays className="size-4" aria-hidden /> Days
          </Button>
        )}
        <FilterMenu
          label="Person"
          value={filters.admin ?? ""}
          onChange={(v) => go({ admin: v || undefined })}
          options={(answer?.staff ?? []).map((s) => ({ value: s.id, label: s.name }))}
          anyLabel="Anyone"
        />
        <FilterMenu
          label="Action"
          value={(filters.action ?? "") as LoggedAction | ""}
          onChange={(v) => go({ action: v || undefined })}
          options={LOGGED_ACTIONS.map((a) => ({ value: a, label: actionLabel(a) }))}
          anyLabel="Any action"
        />
        {!filters.business && <BusinessFilter onPick={(id) => go({ business: id })} />}
        {chips.map((c) => (
          <span
            key={c.key}
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-brand-line bg-brand-subtle pl-3 pr-1 text-sm text-brand-fg"
          >
            {c.label}
            <button
              type="button"
              aria-label={`Clear ${c.label}`}
              onClick={() => go({ [c.key]: undefined, ...(c.also && { [c.also]: undefined }) })}
              className="focus-ring grid size-7 place-items-center rounded-lg hover:bg-brand/10"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
      </div>
      {failure && <FormAlert title={failure.message} />}
      {!answer && !failure ? (
        <TableSkeleton rows={8} columns={3} />
      ) : (
        answer && (
          <div className={cn("space-y-3", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
            <DataTable
              label="Admin audit log"
              rows={answer.rows}
              columns={COLUMNS}
              getRowId={(r) => r.id}
              search={false}
              rowLabel={(r) => `Open: ${auditSentence(r)}`}
              onRowClick={setOpen}
              keyboard
              pageSize={SIZE}
              csv={{ filename: "fowlex-admin-audit" }}
              toolbar={
                <label className="relative block min-w-0 flex-1 sm:max-w-xs">
                  <span className="sr-only">Search the log</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search names, reasons, records, addresses"
                    className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                  />
                </label>
              }
              empty={
                <EmptyState
                  icon={<ScrollText />}
                  title="Nothing in the log matches"
                  description="Clear a filter, or search for something else."
                />
              }
            />
            <ServerPager page={page} size={answer.size} total={answer.total} onPage={turn} />
          </div>
        )
      )}
      {open && <AuditPanel row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Finds a business by name to filter by. */
function BusinessFilter({ onPick }: { onPick: (id: string) => void }) {
  const [q, setQ] = React.useState("");
  const found = useBusinessSearch(q);
  return (
    <div className="relative">
      <label>
        <span className="sr-only">Find a business</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Business"
          className="focus-ring h-9 w-44 rounded-xl border border-line bg-surface px-3 text-sm"
        />
      </label>
      {found.length > 0 && (
        <ul
          aria-label="Businesses found"
          className="absolute left-0 top-10 z-20 w-64 rounded-xl border border-line bg-surface-raised p-1 shadow-lg"
        >
          {found.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(b.id);
                  setQ("");
                }}
                className="focus-ring w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-subtle"
              >
                {b.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A link to all the log's rows about something. */
const trail = (query: Record<string, string>) => `/audit?${new URLSearchParams(query)}`;

/**
 * A row in full: what happened in words, the reason, the values before and after side by side,
 * the request it came from (and what else it changed), the device and address, and links to the
 * person, business and record, and to every row about each.
 */
function AuditPanel({ row, onClose }: { row: AuditRow; onClose: () => void }) {
  const [detail, setDetail] = React.useState<AuditDetail | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  React.useEffect(() => {
    let live = true;
    authRequest<{ row: AuditDetail }>(`/api/audit/${row.id}`, "GET")
      .then((r) => live && setDetail(r.row))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [row.id]);
  const page = recordPage(row.target.type, row.target.id);
  const device = deviceOf(row.userAgent);

  return (
    <Sheet open onClose={onClose} title={auditSentence(row)} subtitle={when(row.at)}>
      <div className="space-y-6">
        <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="text-fg-muted">Why</dt>
          <dd className="text-fg">{row.reason ? `“${row.reason}”` : "No reason was needed."}</dd>
          <dt className="text-fg-muted">Who</dt>
          <dd className="space-x-3">
            {row.admin.id ? (
              <Link
                href={`/staff/${row.admin.id}`}
                className="font-medium text-brand-fg underline-offset-2 hover:underline"
              >
                {row.admin.name || row.admin.email}
              </Link>
            ) : (
              <span>{row.admin.name || row.admin.email || "Someone unknown"}</span>
            )}
            {row.admin.id && (
              <Link href={trail({ admin: row.admin.id })} onClick={onClose} className="text-fg-muted hover:underline">
                Everything they did
              </Link>
            )}
          </dd>
          {row.target.businessId && (
            <>
              <dt className="text-fg-muted">Business</dt>
              <dd className="space-x-3">
                <Link
                  href={`/businesses/${row.target.businessId}`}
                  className="font-medium text-brand-fg underline-offset-2 hover:underline"
                >
                  {row.target.businessName ?? "A business no longer here"}
                </Link>
                <Link
                  href={trail({ business: row.target.businessId })}
                  onClick={onClose}
                  className="text-fg-muted hover:underline"
                >
                  Everything about it
                </Link>
              </dd>
            </>
          )}
          {row.target.type && (
            <>
              <dt className="text-fg-muted">Record</dt>
              <dd className="space-x-3">
                {page ? (
                  <Link href={page} className="font-medium text-brand-fg underline-offset-2 hover:underline">
                    {typeWords(row.target.type)}
                  </Link>
                ) : (
                  <span>{typeWords(row.target.type)}</span>
                )}
                {row.target.id && <code className="font-mono text-xs">{row.target.id}</code>}
                <Link
                  href={trail({ type: row.target.type, ...(row.target.id && { record: row.target.id }) })}
                  onClick={onClose}
                  className="text-fg-muted hover:underline"
                >
                  Everything about it
                </Link>
              </dd>
            </>
          )}
          <dt className="text-fg-muted">From</dt>
          <dd className="text-fg">
            {device ?? "An unknown device"}
            {row.ip && <span className="text-fg-muted"> · {row.ip}</span>}
            {row.userAgent && <span className="mt-0.5 block break-all text-xs text-fg-subtle">{row.userAgent}</span>}
          </dd>
          <dt className="text-fg-muted">Request</dt>
          <dd>
            {row.requestId ? (
              <span className="flex flex-wrap items-center gap-2">
                <code className="font-mono text-xs">{row.requestId}</code>
                <CopyButton value={row.requestId} label="Copy the request id" />
              </span>
            ) : (
              <span className="text-fg-muted">Not kept (before request ids)</span>
            )}
          </dd>
        </dl>

        {failure && <FormAlert title={failure.message} />}
        {!detail && !failure && <p className="text-sm text-fg-muted">Loading the values…</p>}
        {detail && (
          <>
            {detail.before === null && detail.after === null ? (
              <p className="text-sm text-fg-muted">No values were kept for this.</p>
            ) : (
              <Diff before={detail.before} after={detail.after} />
            )}
            {(detail.sameRequest > 0 || detail.records.length > 0) && (
              <section aria-label="The same action" className="space-y-2">
                <h3 className="text-sm font-semibold text-fg-heading">The same action</h3>
                {detail.sameRequest > 0 && (
                  <Link
                    href={trail({ request: row.requestId! })}
                    onClick={onClose}
                    className="text-sm text-brand-fg hover:underline"
                  >
                    {detail.sameRequest === 1 ? "1 more row" : `${detail.sameRequest} more rows`} from this action
                  </Link>
                )}
                {detail.records.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {detail.records.map((r) => (
                      <li key={r.id} className="text-fg">
                        {r.action === "update" ? "Changed" : r.action === "create" ? "Made" : "Touched"}{" "}
                        {typeWords(r.model.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase())}
                        {r.label && <span> “{r.label}”</span>}
                        {r.fields.length > 0 && <span className="text-fg-muted"> ({r.fields.join(", ")})</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** The fields at the top level whose values differ. */
function changedKeys(before: unknown, after: unknown) {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const a = obj(before);
  const b = obj(after);
  return new Set(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
      (k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null),
    ),
  );
}

/** Before and after, side by side (stacked on a phone), each highlighted, the changed fields marked. */
function Diff({ before, after }: { before: unknown; after: unknown }) {
  const changed = changedKeys(before, after);
  return (
    <section aria-label="Before and after" className="grid gap-3 md:grid-cols-2">
      <JsonPane title="Before" value={before} changed={changed} tone="before" />
      <JsonPane title="After" value={after} changed={changed} tone="after" />
    </section>
  );
}

function JsonPane({
  title,
  value,
  changed,
  tone,
}: {
  title: string;
  value: unknown;
  changed: Set<string>;
  tone: "before" | "after";
}) {
  const text = value === null ? "" : JSON.stringify(value, null, 2);
  // The top-level field each line belongs to, so a change marks all of its lines.
  const lines: { line: string; marked: boolean }[] = [];
  let field: string | null = null;
  for (const line of text.split("\n")) {
    const top = /^ {2}"([^"]+)":/.exec(line);
    if (top) field = top[1];
    else if (/^[{}[\]]/.test(line)) field = null;
    lines.push({ line, marked: field !== null && changed.has(field) });
  }
  return (
    <figure className="min-w-0 overflow-hidden rounded-xl border border-line">
      <figcaption className="flex items-center justify-between gap-2 border-b border-line bg-surface-subtle px-3 py-1.5">
        <span className="text-xs font-semibold text-fg-muted">{title}</span>
        {text && <CopyButton value={text} label={`Copy ${title.toLowerCase()}`} />}
      </figcaption>
      {text ? (
        <pre className="max-h-96 overflow-auto py-2 font-mono text-xs leading-5" aria-label={`${title} values`}>
          {lines.map((l, i) => (
            <div
              key={i}
              data-changed={l.marked || undefined}
              className={cn("px-3", l.marked && (tone === "before" ? "bg-danger-subtle" : "bg-success-subtle"))}
            >
              <Highlighted line={l.line} />
            </div>
          ))}
        </pre>
      ) : (
        <p className="px-3 py-2 text-xs text-fg-muted">Nothing</p>
      )}
    </figure>
  );
}

/** One line of JSON in colour: keys, strings, numbers, and true/false/null. */
function Highlighted({ line }: { line: string }) {
  const parts: React.ReactNode[] = [];
  const token = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
  let last = 0;
  for (let m = token.exec(line); m; m = token.exec(line)) {
    if (m.index > last) parts.push(line.slice(last, m.index));
    const [whole, string, colon, number, word] = m;
    const tone = string ? (colon ? "text-brand-fg" : "text-success-fg") : number ? "text-warning-fg" : "text-fg-muted";
    parts.push(
      <span key={m.index} className={tone} data-token={string ? (colon ? "key" : "string") : number ? "number" : word}>
        {string ?? whole}
      </span>,
    );
    if (colon) parts.push(colon);
    last = m.index + whole.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return <>{parts.length ? parts : " "}</>;
}
