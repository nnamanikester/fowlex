import { Suspense } from "react";
import type { Metadata } from "next";

import { RolesMatrix } from "./_components/roles-matrix";
import { StaffManager } from "./_components/staff-manager";
import { Allowed } from "../../_components/coming-soon";
import { PageTabs, readTab } from "@/components/kit/detail-layout";
import { PageHeader } from "@/components/kit/page-header";

export const metadata: Metadata = { title: "Staff" };

const TABS = [
  { id: "people", label: "People" },
  { id: "roles", label: "Roles" },
];

/**
 * Fowlex's own staff (plan step 7.10): who can sign in to the console and as what, adding someone,
 * changing a role, turning an account off and resetting an authenticator (the last super admin is
 * always kept); and what each role may do.
 */
export default function StaffPage({ searchParams }: PageProps<"/admin/staff">) {
  return (
    <Allowed href="/staff">
      <Suspense>
        <Staff searchParams={searchParams} />
      </Suspense>
    </Allowed>
  );
}

async function Staff({ searchParams }: Pick<PageProps<"/admin/staff">, "searchParams">) {
  const tab = readTab(TABS, (await searchParams).tab);
  const tabs = (
    <div className="mb-6">
      <PageTabs tabs={TABS} tab={tab} path="/staff" />
    </div>
  );
  if (tab === "people") return <StaffManager tabs={tabs} />;
  return (
    <>
      <PageHeader
        title="Staff"
        description="Fowlex's own staff, who sign in to this console. Every change is in the audit log."
      />
      {tabs}
      <RolesMatrix />
    </>
  );
}
