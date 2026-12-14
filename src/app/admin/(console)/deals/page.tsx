import type { Metadata } from "next";

import { DealsList } from "./_components/deals-list";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Deals" };

/** Every deal in force, across businesses (deal.create). */
export default function DealsPage() {
  return (
    <Allowed href="/deals">
      <DealsList />
    </Allowed>
  );
}
