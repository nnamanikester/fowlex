import { Suspense } from "react";
import type { Metadata } from "next";

import { MessagesPart } from "../_components/help-parts";
import { ListCardSkeleton, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Your messages" };

/** What this person asked Fowlex, and the answers: read fresh, so a reply shows as soon as it's sent. */
export default function MessagesPage({ searchParams }: PageProps<"/help/messages">) {
  return (
    <Suspense fallback={<ListCardSkeleton rows={3} />}>
      <Messages searchParams={searchParams} />
    </Suspense>
  );
}

async function Messages({ searchParams }: Pick<PageProps<"/help/messages">, "searchParams">) {
  const user = await requireUser();
  const query = await searchParams;
  return (
    <Part fallback={<ListCardSkeleton rows={3} />} label="Your messages">
      <MessagesPart user={user} query={query} />
    </Part>
  );
}
