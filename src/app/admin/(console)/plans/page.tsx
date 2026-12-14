import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Plans" };

export default function PlansPage() {
  return <ComingSoon href="/plans" />;
}
