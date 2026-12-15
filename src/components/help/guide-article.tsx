import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { CategoryIcon } from "./category-icon";
import { GuideVote } from "./guide-vote";
import { GuideList } from "./help-home";
import { GuideBody } from "./markdown";
import { HELP_CATEGORIES } from "@/lib/help/catalog";
import type { GuideView } from "@/lib/help/service";

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Africa/Lagos",
});

/**
 * One guide, to read: where it sits (Help › topic), its title and one line, the steps, "Was this
 * helpful?", guides like it, and a way to ask when it didn't answer (`contact`).
 */
export function GuideArticle({ guide, contact }: { guide: GuideView; contact?: React.ReactNode }) {
  const topic = HELP_CATEGORIES[guide.category];
  return (
    <article className="mx-auto max-w-2xl space-y-6">
      <nav aria-label="Help" className="flex items-center gap-1.5 text-sm">
        <Link href="/help" className="focus-ring inline-flex items-center gap-1 rounded-md font-semibold text-brand-fg">
          <ChevronLeft className="size-4" aria-hidden />
          Help
        </Link>
        <span className="text-fg-subtle" aria-hidden>
          /
        </span>
        <Link
          href={`/help/topics/${guide.category}`}
          className="focus-ring truncate rounded-md text-fg-muted hover:text-fg"
        >
          {topic?.label}
        </Link>
      </nav>

      <header className="ob-enter-rise flex items-start gap-4">
        <CategoryIcon category={guide.category} className="mt-1 hidden size-12 sm:grid" />
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-2xl font-extrabold tracking-tight text-fg-heading sm:text-[1.75rem]">{guide.title}</h1>
          {guide.summary && <p className="text-base text-fg-muted">{guide.summary}</p>}
          <p className="text-xs text-fg-subtle">Updated {DAY.format(new Date(guide.updatedAt))}</p>
        </div>
      </header>

      <div className="rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6">
        <GuideBody source={guide.body} />
      </div>

      <GuideVote slug={guide.slug} initial={guide.myVote} />

      {guide.related.length > 0 && (
        <section aria-labelledby="help-related" className="space-y-3">
          <h2 id="help-related" className="text-lg font-bold text-fg-heading">
            Related guides
          </h2>
          <GuideList guides={guide.related} />
        </section>
      )}

      {contact}
    </article>
  );
}
