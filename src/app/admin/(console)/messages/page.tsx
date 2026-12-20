import { Suspense } from "react";
import type { Metadata } from "next";

import { MessagesDesk } from "./_components/messages-desk";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Messages" };

/** Messages to businesses (messages.send): What's new and notices, drafts to ended, with what people did. */
export default function MessagesPage() {
  return (
    <Allowed href="/messages">
      <Suspense>
        <MessagesDesk />
      </Suspense>
    </Allowed>
  );
}
