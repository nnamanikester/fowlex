import type { Metadata } from "next";

import { SubscriptionsList } from "./_components/subscriptions-list";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Subscriptions" };

/** Every subscription across businesses, with the monthly revenue (subscription.change or payments.read). */
export default function SubscriptionsPage() {
  return (
    <Allowed href="/subscriptions">
      <SubscriptionsList />
    </Allowed>
  );
}
