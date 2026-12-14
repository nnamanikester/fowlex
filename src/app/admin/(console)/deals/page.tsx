import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Deals" };

export default function DealsPage() {
  return <ComingSoon href="/deals" />;
}
