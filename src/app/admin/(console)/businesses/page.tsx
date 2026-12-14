import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Businesses" };

export default function BusinessesPage() {
  return <ComingSoon href="/businesses" />;
}
