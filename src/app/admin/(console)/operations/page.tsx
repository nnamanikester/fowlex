import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Operations" };

export default function OperationsPage() {
  return <ComingSoon href="/operations" />;
}
