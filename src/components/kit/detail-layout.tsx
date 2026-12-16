import * as React from "react";
import Link from "next/link";

import { IdText } from "./id-text";
import { cn } from "@/lib/utils";

export type DetailTab = { id: string; label: string; count?: number };

/** The address of a tab: the page's path with `?tab=` (none for the first), the rest kept. */
export function tabHref(
  path: string,
  tabs: DetailTab[],
  id: string,
  query: Record<string, string | string[] | undefined> = {},
) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (k !== "tab" && typeof v === "string") params.set(k, v);
  if (id !== tabs[0]?.id) params.set("tab", id);
  const s = params.toString();
  return s ? `${path}?${s}` : path;
}

/** The tab an address asks for, or the first. */
export const readTab = (tabs: DetailTab[], raw: unknown) => tabs.find((t) => t.id === raw)?.id ?? tabs[0]?.id ?? "";

/**
 * One record's page (a business, a staff member): a header that says what it is and where it
 * stands (name, status pills, a line of facts, its few actions), tabs in the address (`?tab=`) so a
 * view can be shared, the tab's content, and a facts rail on the right (ids to copy, dates, owner)
 * that drops under the content on smaller screens.
 */
export function DetailLayout({
  title,
  avatar,
  status,
  meta,
  actions,
  tabs,
  tab,
  path,
  query,
  facts,
  children,
}: {
  title: React.ReactNode;
  /** A tile or avatar before the title. */
  avatar?: React.ReactNode;
  /** Status pills beside the title (always words). */
  status?: React.ReactNode;
  /** A line of short facts under the title: "Owner Chika Eze · Joined 3 Mar 2026". */
  meta?: React.ReactNode[];
  /** The record's few actions (three at most; the rest in a menu). */
  actions?: React.ReactNode;
  tabs?: DetailTab[];
  /** The tab shown (from readTab). */
  tab?: string;
  /** The page's own path, for the tabs' links. */
  path?: string;
  /** The rest of the address, kept as tabs change. */
  query?: Record<string, string | string[] | undefined>;
  /** The facts rail. */
  facts?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          {avatar && <div className="shrink-0">{avatar}</div>}
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 text-2xl font-extrabold tracking-tight text-fg-heading [overflow-wrap:anywhere]">
                {title}
              </h1>
              {status}
            </div>
            {meta && meta.length > 0 && (
              <ul className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-muted">
                {meta.map((m, i) => (
                  <li key={i} className="flex items-center gap-2">
                    {i > 0 && (
                      <span aria-hidden className="text-fg-subtle/60">
                        ·
                      </span>
                    )}
                    {m}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </header>

      {tabs && tabs.length > 1 && path && <PageTabs tabs={tabs} tab={tab} path={path} query={query} />}

      <div className={cn("grid gap-6", facts && "lg:grid-cols-[minmax(0,1fr)_19rem]")}>
        <div className="min-w-0 space-y-6">{children}</div>
        {facts && (
          <aside aria-label="Facts" className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:self-start">
            {facts}
          </aside>
        )}
      </div>
    </div>
  );
}

/**
 * A page's sections as tabs in the address (`?tab=`, none for the first), the rest of the address
 * kept: on a record's page (DetailLayout) or any page with parts (Treasury). Scrolls sideways on a
 * phone rather than wrapping.
 */
export function PageTabs({
  tabs,
  tab,
  path,
  query,
}: {
  tabs: DetailTab[];
  tab?: string;
  path: string;
  query?: Record<string, string | string[] | undefined>;
}) {
  return (
    <nav aria-label="Sections" className="-mx-4 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
      <ul className="-mb-px flex min-w-max gap-6">
        {tabs.map((t) => {
          const current = t.id === tab;
          return (
            <li key={t.id}>
              <Link
                href={tabHref(path, tabs, t.id, query)}
                scroll={false}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "focus-ring inline-flex h-10 items-center gap-1.5 rounded-t-md border-b-2 text-sm font-semibold transition-colors",
                  current ? "border-admin text-fg" : "border-transparent text-fg-muted hover:text-fg",
                )}
              >
                {t.label}
                {t.count !== undefined && (
                  <span className="num rounded-full bg-surface-muted px-1.5 text-[11px] font-bold text-fg-muted">
                    {t.count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export type Fact = { label: string; value: React.ReactNode; copy?: string };

/** A card of label-and-value pairs for the facts rail; `copy` makes a value an id to copy. */
export function Facts({ title, items }: { title?: string; items: Fact[] }) {
  return (
    <section aria-label={title} className="rounded-xl border border-line bg-surface p-4 shadow-card">
      {title && <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">{title}</h2>}
      <dl className="space-y-3 text-sm">
        {items.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-xs text-fg-muted">{f.label}</dt>
            <dd className="min-w-0 text-fg [overflow-wrap:anywhere]">
              {f.copy ? <IdText value={f.copy} /> : (f.value ?? <span className="text-fg-subtle">Not set</span>)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
