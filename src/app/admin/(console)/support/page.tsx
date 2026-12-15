import type { Metadata } from "next";

import { SupportInbox } from "./_components/support-inbox";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Support" };

/** Messages businesses send from the app's Help, answered here (support.reply). */
export default function SupportPage() {
  return (
    <Allowed href="/support">
      <SupportInbox />
    </Allowed>
  );
}
