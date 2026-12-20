import { Suspense } from "react";
import type { Metadata } from "next";

import { MessageEditor } from "../_components/message-editor";
import { Allowed } from "../../../_components/coming-soon";

export const metadata: Metadata = { title: "Message" };

/** One message to businesses: change it, publish, take it down, duplicate, and what people did. */
export default function MessagePage({ params }: PageProps<"/admin/messages/[id]">) {
  return (
    <Allowed href="/messages">
      <Suspense>
        <Editor params={params} />
      </Suspense>
    </Allowed>
  );
}

async function Editor({ params }: Pick<PageProps<"/admin/messages/[id]">, "params">) {
  return <MessageEditor id={(await params).id} />;
}
