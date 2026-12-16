import type { Metadata } from "next";

import { MessagesBoard } from "./_components/messages-board";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit/page-header";

export const metadata: Metadata = { title: "Messages" };

/**
 * Messages to businesses (plan step 7.8): what's new and notices, shown at the top of the app to
 * every business, a plan or one business, and emailed to the owners when asked (messages.send).
 */
export default function MessagesPage() {
  return (
    <Allowed href="/messages">
      <div className="space-y-6">
        <PageHeader
          title="Messages"
          description="What's new and notices for businesses, at the top of the app until each person puts it away, and by email to owners when it matters."
        />
        <MessagesBoard />
      </div>
    </Allowed>
  );
}
