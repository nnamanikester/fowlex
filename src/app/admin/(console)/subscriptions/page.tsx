import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Subscriptions" };

export default function SubscriptionsPage() {
  return <ComingSoon href="/subscriptions" />;
}
