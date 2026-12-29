import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { PageSkeleton } from "../../../_components/require-permission";
import { CategoryIcon } from "@/components/help/category-icon";
import { TopicGuidesPart } from "../../_components/help-parts";
import { ListCardSkeleton, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { HELP_CATEGORIES, type HelpCategory } from "@/lib/help/catalog";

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
  const { category } = await params;
  const user = await requireUser();
  if (!(category in HELP_CATEGORIES)) notFound();
  const key = category as HelpCategory;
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
      <Part fallback={<ListCardSkeleton rows={3} title={false} />} label="The guides">
        <TopicGuidesPart user={user} category={key} />
      </Part>
    </div>
  );
}
