"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Plus, Search, ThumbsDown, ThumbsUp } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState, PageHeader, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress, useLoaded, useSearchBox } from "@/components/tables/use-paged";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { HELP_CATEGORIES, HELP_CATEGORY_KEYS, type HelpCategory } from "@/lib/help/catalog";
import type { ListedArticle } from "@/lib/help/admin";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";

type Status = "all" | "published" | "draft";
type Board = Paged<ListedArticle> & { counts: Record<Status, number> };
const SIZE = 50;
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * The help centre in the console (help.edit): every guide by topic, in the order the app shows
 * them, with whether it's published, how many found it helpful, and when it last changed. Search
 * and filters narrow it; arrows move a guide up or down its topic; a guide opens in the editor.
 */
export function HelpBoard() {
  const { params, go } = useAddress();
  const page = pageIn(params);
  const q = params.get("q") ?? "";
  const category = (HELP_CATEGORY_KEYS as string[]).includes(params.get("category") ?? "")
    ? (params.get("category") as HelpCategory)
    : "all";
  const status: Status =
    params.get("status") === "published" || params.get("status") === "draft" ? (params.get("status") as Status) : "all";
  const url = `/api/help?${new URLSearchParams({
    page: String(page),
    size: String(SIZE),
    ...(q && { q }),
    ...(category !== "all" && { category }),
    ...(status !== "all" && { status }),
  })}`;
  const { data, stale, failure: loadFailure, reload } = useLoaded<Board>(url);
  const [search, setSearch] = useSearchBox(q, (next) => go({ q: next, page: undefined }));
  const [moving, setMoving] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const articles = data?.rows;

  const move = async (article: ListedArticle, by: -1 | 1) => {
    setMoving(true);
    try {
      await authRequest("/api/help/order", "POST", { id: article.id, by });
      await reload();
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setMoving(false);
    }
  };

  const groups = HELP_CATEGORY_KEYS.map((key) => ({
    key,
    rows: (articles ?? []).filter((a) => a.category === key),
  })).filter((g) => g.rows.length);
  const ordering = !q;
  const problem = failure ?? loadFailure;
  const filtered = !!q || category !== "all" || status !== "all";

  return (
    <>
      <PageHeader
        title="Help"
        description="The guides businesses read in the app. A change to a published guide shows there at once."
        actions={
          <LinkButton href="/help/new" size="sm">
            <Plus className="size-4" aria-hidden />
            New guide
          </LinkButton>
        }
      />
      {problem && <FormAlert title={problem.message} />}
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative md:max-w-xs md:flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search guides"
            placeholder="Search guides"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="md:w-56">
          <Select
            aria-label="Topic"
            value={category}
            onChange={(e) => go({ category: e.target.value === "all" ? undefined : e.target.value, page: undefined })}
          >
            <option value="all">Every topic</option>
            {HELP_CATEGORY_KEYS.map((key) => (
              <option key={key} value={key}>
                {HELP_CATEGORIES[key].label}
              </option>
            ))}
          </Select>
        </div>
        <Segmented
          label="Status"
          size="sm"
          value={status}
          onChange={(next) => go({ status: next === "all" ? undefined : next, page: undefined })}
          options={[
            { value: "all", label: data ? `All ${data.counts.all}` : "All" },
            { value: "published", label: data ? `Published ${data.counts.published}` : "Published" },
            { value: "draft", label: data ? `Drafts ${data.counts.draft}` : "Drafts" },
          ]}
        />
      </div>

      {!articles && !problem && <p className="text-sm text-fg-muted">Loading the guides…</p>}
      {articles && !groups.length && (
        <Panel>
          <EmptyState
            icon={<Search />}
            title={filtered ? "No guide matches" : "No guides yet"}
            description={filtered ? "Try other words or filters." : "Write the first one."}
          />
        </Panel>
      )}
      <div className={cn("space-y-6", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
        {groups.map(({ key, rows }) => {
          return (
            <Panel key={key} label={HELP_CATEGORIES[key].label} title={HELP_CATEGORIES[key].label} flush>
              <ul className="divide-y divide-line">
                {rows.map((a) => {
                  return (
                    <li key={a.id} className="flex items-center gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/help/${a.id}`}
                            className="focus-ring rounded font-semibold text-fg-heading hover:text-brand-fg"
                          >
                            {a.title}
                          </Link>
                          <Badge tone={a.status === "published" ? "success" : "neutral"} dot>
                            {a.status === "published" ? "Published" : "Draft"}
                          </Badge>
                          {a.popular && <Badge tone="brand">Popular</Badge>}
                        </div>
                        <p className="truncate text-sm text-fg-muted">{a.summary || "No summary yet."}</p>
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
                          <span>
                            {a.pages.length
                              ? `On ${a.pages.length} ${a.pages.length === 1 ? "screen" : "screens"}`
                              : "On no screen"}
                          </span>
                          <span className="inline-flex items-center gap-1" title="Found it helpful">
                            <ThumbsUp className="size-3" aria-hidden />
                            <span className="sr-only">Helpful:</span>
                            {a.helpful.yes}
                          </span>
                          <span className="inline-flex items-center gap-1" title="Didn't">
                            <ThumbsDown className="size-3" aria-hidden />
                            <span className="sr-only">Not helpful:</span>
                            {a.helpful.no}
                          </span>
                          <span>
                            Updated {DAY.format(new Date(a.updatedAt))}
                            {a.updatedByName ? ` by ${a.updatedByName}` : ""}
                          </span>
                        </p>
                      </div>
                      {ordering && (
                        <div className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            aria-label={`Move ${a.title} up`}
                            disabled={moving || a.first}
                            onClick={() => void move(a, -1)}
                            className="focus-ring grid size-9 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle disabled:opacity-30"
                          >
                            <ArrowUp className="size-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${a.title} down`}
                            disabled={moving || a.last}
                            onClick={() => void move(a, 1)}
                            className="focus-ring grid size-9 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle disabled:opacity-30"
                          >
                            <ArrowDown className="size-4" aria-hidden />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          );
        })}
      </div>
      {data && (
        <div className="mt-4">
          <ServerPager page={data.page} size={data.size} total={data.total} onPage={(p) => go({ page: p })} />
        </div>
      )}
    </>
  );
}
