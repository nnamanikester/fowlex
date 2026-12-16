import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton } from "../../_components/require-permission";
import { MyMessages } from "@/components/help/my-messages";
import { requireUser } from "@/lib/auth/current-user";
import { myThreads } from "@/lib/help/support";

export const metadata: Metadata = { title: "Your messages" };

/** What this person asked Fowlex, and the answers: read fresh, so a reply shows as soon as it's sent. */
export default function MessagesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Messages />
    </Suspense>
  );
}

async function Messages() {
  const user = await requireUser();
  return <MyMessages threads={await myThreads(user)} />;
}
