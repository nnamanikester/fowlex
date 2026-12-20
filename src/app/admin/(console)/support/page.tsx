import { Suspense } from "react";
import type { Metadata } from "next";

import { SupportDesk } from "./_components/support-desk";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Support" };

/**
 * Messages businesses send from the app's Help, answered here (support.reply): queues, reply
 * timers, who's on it, priority and tags, replies and the team's notes, and saved replies.
 */
export default function SupportPage() {
  return (
    <Allowed href="/support">
      <Suspense>
        <SupportDesk />
      </Suspense>
    </Allowed>
  );
}
