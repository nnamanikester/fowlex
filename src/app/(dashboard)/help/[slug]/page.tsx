import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageSkeleton } from "../../_components/require-permission";
import { GuideArticle } from "@/components/help/guide-article";
import { StillStuck } from "@/components/help/my-messages";
import { requireUser } from "@/lib/auth/current-user";
import { guideBySlug } from "@/lib/help/service";

export const metadata: Metadata = { title: "Help" };

/** One guide. Read fresh on each visit, so a fix made in the console shows at once. */
export default function GuidePage({ params }: PageProps<"/help/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Guide params={params} />
    </Suspense>
  );
}

async function Guide({ params }: Pick<PageProps<"/help/[slug]">, "params">) {
  const [{ slug }, user] = await Promise.all([params, requireUser()]);
  const guide = await guideBySlug(user, slug);
  if (!guide) notFound();
  return <GuideArticle guide={guide} contact={<StillStuck from={`/help/${guide.slug}`} />} />;
}
