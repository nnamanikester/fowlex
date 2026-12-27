import { GuideList } from "@/components/help/help-home";
import { MyMessages } from "@/components/help/my-messages";
import type { CurrentUser } from "@/lib/auth/current-user";
import type { HelpCategory } from "@/lib/help/catalog";
import { publishedGuides } from "@/lib/help/service";
import { MY_THREADS_PAGE, myThreads } from "@/lib/help/support";
import { pageOfQuery } from "@/lib/paging";

/** The help centre's parts (17.10): a topic's guides, and the person's messages, each on its own. */
export async function TopicGuidesPart({ user, category }: { user: CurrentUser; category: HelpCategory }) {
  const guides = (await publishedGuides(user)).filter((g) => g.category === category);
  return guides.length ? (
    <GuideList guides={guides} />
  ) : (
    <p className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-sm text-fg-muted">
      No guides here yet.
    </p>
  );
}

export async function MessagesPart({
  user,
  query,
}: {
  user: CurrentUser;
  query: Record<string, string | string[] | undefined>;
}) {
  return <MyMessages threads={await myThreads(user, pageOfQuery(query, { size: MY_THREADS_PAGE }))} />;
}
