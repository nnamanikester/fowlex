import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { PageSkeleton } from "../../../_components/require-permission";
import { CategoryIcon } from "@/components/help/category-icon";
import { GuideList } from "@/components/help/help-home";
import { requireUser } from "@/lib/auth/current-user";
import { HELP_CATEGORIES, type HelpCategory } from "@/lib/help/catalog";
import { publishedGuides } from "@/lib/help/service";

export const metadata: Metadata = { title: "Help" };

/** One topic's guides, in their order. */
export default function TopicPage({ params }: PageProps<"/help/topics/[category]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Topic params={params} />
    </Suspense>
  );
}

async function Topic({ params }: Pick<PageProps<"/help/topics/[category]">, "params">) {
  const [{ category }, user] = await Promise.all([params, requireUser()]);
  if (!(category in HELP_CATEGORIES)) notFound();
  const key = category as HelpCategory;
  const guides = (await publishedGuides(user)).filter((g) => g.category === key);
  const { label, about } = HELP_CATEGORIES[key];
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/help"
        className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
      >
        <ChevronLeft className="size-4" aria-hidden />
        Help
      </Link>
      <header className="ob-enter-rise flex items-center gap-4">
        <CategoryIcon category={key} className="size-12" />
        <div className="min-w-0 space-y-0.5">
          <h1 className="text-2xl font-extrabold tracking-tight text-fg-heading">{label}</h1>
          <p className="text-base text-fg-muted">{about}</p>
        </div>
      </header>
      {guides.length ? (
        <GuideList guides={guides} />
      ) : (
        <p className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-sm text-fg-muted">
          No guides here yet.
        </p>
      )}
    </div>
  );
}
