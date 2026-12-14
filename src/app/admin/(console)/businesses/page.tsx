import type { Metadata } from "next";

import { BusinessList } from "./_components/business-list";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit/page-header";

export const metadata: Metadata = { title: "Businesses" };

/** Every business on Fowlex, searchable by name, with its plan. */
export default function BusinessesPage() {
  return (
    <Allowed href="/businesses">
      <PageHeader title="Businesses" description="Every business on Fowlex, with its plan. Open one to see more." />
      <BusinessList />
    </Allowed>
  );
}
