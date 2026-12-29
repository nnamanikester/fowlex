"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, SearchX, Sparkles, X } from "lucide-react";

import { CategoryIcon } from "./category-icon";
import { useGuidesOnPhone } from "./guides-on-phone";
import { AsOf } from "@/components/offline/as-of";
import { PartFailed } from "@/components/kit/part-error";
import { Stagger } from "@/components/onboarding/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { HELP_CATEGORIES, HELP_CATEGORY_KEYS, type HelpCategory } from "@/lib/help/catalog";
import { buildIndex, search } from "@/lib/help/search";
import type { GuideCard } from "@/lib/help/service";
import { useLaterState } from "@/lib/use-later";
import { cn } from "@/lib/utils";

const NO_GUIDES: GuideCard[] = [];

/** The guides arriving: a few lines, then the topics' cards. */
function GuidesSkeleton() {
  return (
    <div role="status" aria-label="Loading the guides" className="space-y-3">
      <Skeleton className="h-6 w-28" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-xl" />
      ))}
      <div className="grid grid-cols-2 gap-3 pt-5">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

/**
 * The help centre's front page: a big search box first (focused on a computer, not on a phone,
 * where the keyboard would cover the page), then the popular guides, then every topic as a calm
 * card. Searching is instant and forgiving (src/lib/help/search.ts), in the browser over the
 * guides this person may read; the question stays in the address, so Back returns to the answers.
 */
export function HelpHome({
  guides: arriving,
  initialQuery = "",
  contact,
}: {
  /** The guides: on their way (17.10), so the search box shows at once and they fill in. */
  guides: Promise<GuideCard[]> | GuideCard[];
  initialQuery?: string;
  /** "Still stuck?" under the answers, when there's a way to reach Fowlex. */
  contact?: React.ReactNode;
}) {
  const router = useRouter();
  const later = useLaterState(arriving);
  // With no signal, the guides this phone kept: still read and searched here.
  const onPhone = useGuidesOnPhone(later);
  const guides = onPhone?.guides ?? NO_GUIDES;
  const [query, setQuery] = React.useState(initialQuery);
  const index = React.useMemo(() => buildIndex(guides), [guides]);
  const hits = React.useMemo(() => search(index, query), [index, query]);
  const asking = query.trim().length > 0;
  const input = React.useRef<HTMLInputElement>(null);

  // On a computer the box is ready to type in; on a phone the keyboard waits for a tap.
  React.useEffect(() => {
    if (window.matchMedia?.("(min-width: 1024px) and (pointer: fine)").matches) input.current?.focus();
  }, []);
  // The question in the address, without a round trip.
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (query.trim()) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [query]);

  const popular = guides.filter((g) => g.popular).slice(0, 6);
  const topics = HELP_CATEGORY_KEYS.map((key) => ({
    key,
    count: guides.filter((g) => g.category === key).length,
  })).filter((t) => t.count > 0);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-4 pt-1 sm:pt-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-brand-fg">Help centre</p>
          <h1 className="text-[1.75rem] font-black leading-tight tracking-tight text-fg-heading">How can we help?</h1>
        </div>
        <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
          <label htmlFor="help-search" className="sr-only">
            Search the guides
          </label>
          <Search
            className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <input
            ref={input}
            id="help-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try “feed”, “sell birds” or “invoice”"
            autoComplete="off"
            enterKeyHint="search"
            className="h-14 w-full rounded-xl border border-line-strong bg-surface pl-12 pr-12 text-[16px] text-fg shadow-card transition-[border-color,box-shadow] duration-150 placeholder:text-fg-subtle focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 [&::-webkit-search-cancel-button]:hidden"
          />
          {asking && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
              aria-label="Clear the search"
              className="focus-ring absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-fg-subtle hover:bg-surface-subtle hover:text-fg"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </form>
      </header>

      {onPhone?.takenAt && <AsOf takenAt={onPhone.takenAt} />}
      {later.state === "waiting" ? (
        <GuidesSkeleton />
      ) : later.state === "failed" && !onPhone ? (
        <PartFailed error={later.error} retry={() => router.refresh()} label="The guides" />
      ) : asking ? (
        <section aria-label="Search results" className="space-y-3">
          <p className="text-sm text-fg-muted" aria-live="polite">
            {hits.length
              ? `${hits.length} ${hits.length === 1 ? "guide" : "guides"} for “${query.trim()}”`
              : `Nothing found for “${query.trim()}”`}
          </p>
          {hits.length ? (
            <GuideList key={query.trim()} guides={hits.map((h) => h.guide)} showCategory />
          ) : (
            <div className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
              <span className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-surface-subtle text-fg-muted">
                <SearchX className="size-5" aria-hidden />
              </span>
              <p className="font-bold text-fg-heading">No guide for that yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-fg-muted">
                Try fewer or other words, like “feed” or “invoice”, or look through the topics.
              </p>
            </div>
          )}
          {contact}
        </section>
      ) : (
        <>
          {popular.length > 0 && (
            <section aria-labelledby="help-popular" className="space-y-3">
              <h2 id="help-popular" className="flex items-center gap-2 text-lg font-bold text-fg-heading">
                <Sparkles className="size-4 text-brand" aria-hidden />
                Popular
              </h2>
              <GuideList guides={popular} showCategory />
            </section>
          )}
          <section aria-labelledby="help-topics" className="space-y-3">
            <h2 id="help-topics" className="text-lg font-bold text-fg-heading">
              Topics
            </h2>
            <Stagger as="ul" from={1} className="grid grid-cols-2 gap-3">
              {topics.map(({ key, count }) => (
                <TopicCard key={key} category={key} count={count} />
              ))}
            </Stagger>
          </section>
          {contact}
        </>
      )}
    </div>
  );
}

function TopicCard({ category, count }: { category: HelpCategory; count: number }) {
  const { label, about } = HELP_CATEGORIES[category];
  return (
    <Link
      href={`/help/topics/${category}`}
      className="focus-ring ob-press group flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong sm:flex-row sm:items-start sm:gap-3.5"
    >
      <CategoryIcon category={category} />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="block font-bold text-fg-heading">{label}</span>
        <span className="hidden text-sm text-fg-muted sm:block">{about}</span>
        <span className="block pt-1 text-xs font-semibold text-fg-subtle">
          {count} {count === 1 ? "guide" : "guides"}
        </span>
      </span>
      <ChevronRight
        className="mt-2.5 hidden size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 sm:block"
        aria-hidden
      />
    </Link>
  );
}

/** Guides as a list of rows: title, one line, and (in search and Popular) the topic. */
export function GuideList({
  guides,
  showCategory = false,
  className,
}: {
  guides: Pick<GuideCard, "slug" | "title" | "summary" | "category">[];
  showCategory?: boolean;
  className?: string;
}) {
  return (
    <Stagger
      as="ul"
      from={0}
      className={cn(
        "divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card",
        className,
      )}
    >
      {guides.map((g) => (
        <Link
          key={g.slug}
          href={`/help/${g.slug}`}
          className="focus-ring group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-subtle/70"
        >
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="block font-semibold text-fg-heading">{g.title}</span>
            {g.summary && <span className="block text-sm text-fg-muted">{g.summary}</span>}
            {showCategory && (
              <span className="block pt-0.5 text-xs font-semibold text-fg-subtle">
                {HELP_CATEGORIES[g.category]?.label}
              </span>
            )}
          </span>
          <ChevronRight
            className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
      ))}
    </Stagger>
  );
}
