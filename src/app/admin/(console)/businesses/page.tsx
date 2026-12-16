import type { Metadata } from "next";

import { BusinessList } from "./_components/business-list";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit/page-header";

export const metadata: Metadata = { title: "Businesses" };

/** Every business on Fowlex (plan step 7.2): views, filters, search, columns and CSV. */
export default function BusinessesPage() {
  return (
    <Allowed href="/businesses">
      <PageHeader
        title="Businesses"
        description="Every business on Fowlex: who owns it, what it pays, how it's doing. Open one to see everything."
      />
      <BusinessList />
    </Allowed>
  );
}
