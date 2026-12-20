import type { Metadata } from "next";

import { MessageEditor } from "../_components/message-editor";
import { Allowed } from "../../../_components/coming-soon";

export const metadata: Metadata = { title: "New message" };

/** Writing a new message to businesses (messages.send). */
export default function NewMessagePage() {
  return (
    <Allowed href="/messages">
      <MessageEditor id={null} />
    </Allowed>
  );
}
