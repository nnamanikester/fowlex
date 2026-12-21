import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton } from "../../_components/require-permission";
import { MyMessages } from "@/components/help/my-messages";
import { requireUser } from "@/lib/auth/current-user";
import { MY_THREADS_PAGE, myThreads } from "@/lib/help/support";
import { pageOfQuery } from "@/lib/paging";

export const metadata: Metadata = { title: "Your messages" };

/** What this person asked Fowlex, and the answers: read fresh, so a reply shows as soon as it's sent. */
export default function MessagesPage({ searchParams }: PageProps<"/help/messages">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Messages searchParams={searchParams} />
    </Suspense>
  );
}

async function Messages({ searchParams }: Pick<PageProps<"/help/messages">, "searchParams">) {
  const user = await requireUser();
  const ask = pageOfQuery(await searchParams, { size: MY_THREADS_PAGE });
  return <MyMessages threads={await myThreads(user, ask)} />;
}
