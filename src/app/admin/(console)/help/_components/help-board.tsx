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
import { type AuthError, authRequest } from "@/lib/auth/client";
import { HELP_CATEGORIES, HELP_CATEGORY_KEYS, type HelpCategory } from "@/lib/help/catalog";
import type { ArticleRow } from "@/lib/help/admin";
import { buildIndex, search } from "@/lib/help/search";
import { plainText } from "@/lib/help/markdown";

type Status = "all" | "published" | "draft";
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * The help centre in the console (help.edit): every guide by topic, in the order the app shows
 * them, with whether it's published, how many found it helpful, and when it last changed. Search
 * and filters narrow it; arrows move a guide up or down its topic; a guide opens in the editor.
 */
export function HelpBoard() {
  const [articles, setArticles] = React.useState<ArticleRow[] | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<HelpCategory | "all">("all");
  const [status, setStatus] = React.useState<Status>("all");
  const [moving, setMoving] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    authRequest<{ articles: ArticleRow[] }>("/api/help", "GET")
      .then((r) => live && setArticles(r.articles))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  const index = React.useMemo(
    () => buildIndex((articles ?? []).map((a) => ({ ...a, text: plainText(a.body) }))),
    [articles],
  );
  const shown = React.useMemo(() => {
    if (!articles) return [];
    const found = query.trim() ? search(index, query, 200).map((h) => h.guide as ArticleRow) : articles;
    return found.filter(
      (a) => (category === "all" || a.category === category) && (status === "all" || a.status === status),
    );
  }, [articles, index, query, category, status]);

  const move = async (article: ArticleRow, by: -1 | 1) => {
    const siblings = articles!.filter((a) => a.category === article.category);
    const at = siblings.findIndex((a) => a.id === article.id);
    const to = at + by;
    if (to < 0 || to >= siblings.length) return;
    const ids = siblings.map((a) => a.id);
    [ids[at], ids[to]] = [ids[to], ids[at]];
    setMoving(true);
    try {
      const r = await authRequest<{ articles: ArticleRow[] }>("/api/help/order", "POST", {
        category: article.category,
        ids,
      });
      setArticles(r.articles);
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setMoving(false);
    }
  };

  const groups = HELP_CATEGORY_KEYS.map((key) => ({ key, rows: shown.filter((a) => a.category === key) })).filter(
    (g) => g.rows.length,
  );
  const ordering = !query.trim();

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
      {failure && <FormAlert title={failure.message} />}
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="md:w-56">
          <Select
            aria-label="Topic"
            value={category}
            onChange={(e) => setCategory(e.target.value as HelpCategory | "all")}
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
          onChange={setStatus}
          options={[
            { value: "all", label: "All" },
            { value: "published", label: "Published" },
            { value: "draft", label: "Drafts" },
          ]}
        />
      </div>

      {!articles && !failure && <p className="text-sm text-fg-muted">Loading the guides…</p>}
      {articles && !groups.length && (
        <Panel>
          <EmptyState
            icon={<Search />}
            title={articles.length ? "No guide matches" : "No guides yet"}
            description={articles.length ? "Try other words or filters." : "Write the first one."}
          />
        </Panel>
      )}
      <div className="space-y-6">
        {groups.map(({ key, rows }) => {
          const all = articles!.filter((a) => a.category === key);
          return (
            <Panel key={key} label={HELP_CATEGORIES[key].label} title={HELP_CATEGORIES[key].label} flush>
              <ul className="divide-y divide-line">
                {rows.map((a) => {
                  const at = all.findIndex((x) => x.id === a.id);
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
                            disabled={moving || at === 0}
                            onClick={() => void move(a, -1)}
                            className="focus-ring grid size-9 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle disabled:opacity-30"
                          >
                            <ArrowUp className="size-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${a.title} down`}
                            disabled={moving || at === all.length - 1}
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
    </>
  );
}
