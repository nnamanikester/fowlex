import type { Metadata } from "next";

import { HelpBoard } from "./_components/help-board";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Help" };

/** The help centre's guides, written and published here (help.edit). */
export default function HelpPage() {
  return (
    <Allowed href="/help">
      <HelpBoard />
    </Allowed>
  );
}
