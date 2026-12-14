import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Help" };

export default function HelpPage() {
  return <ComingSoon href="/help" />;
}
