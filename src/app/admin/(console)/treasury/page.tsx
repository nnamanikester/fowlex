import { Suspense } from "react";
import type { Metadata } from "next";

import { FeesPanel } from "./_components/fees-panel";
import { LedgerExplorer } from "./_components/ledger-explorer";
import { TreasuryBoard } from "./_components/treasury-board";
import { Allowed } from "../../_components/coming-soon";
import { PageTabs, readTab } from "@/components/kit/detail-layout";
import { PageHeader } from "@/components/kit/page-header";

export const metadata: Metadata = { title: "Treasury" };

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "ledger", label: "Ledger" },
  { id: "fees", label: "Fees and failures" },
];

/**
 * Fowlex's money (plan step 7.6), in tabs: the Overview (Paystack beside the platform wallet, their
 * difference, what's held and ours, the sync and its alerts, money waiting, funding, corrections as
 * reversing entries); the Ledger of every wallet, searchable; and Paystack's real fees by kind with
 * the transfers that failed. Withdrawals and freezes have their own page.
 */
export default function TreasuryPage({ searchParams }: PageProps<"/admin/treasury">) {
  return (
    <Allowed href="/treasury">
      <Suspense>
        <Treasury searchParams={searchParams} />
      </Suspense>
    </Allowed>
  );
}

async function Treasury({ searchParams }: Pick<PageProps<"/admin/treasury">, "searchParams">) {
  const tab = readTab(TABS, (await searchParams).tab);
  const header = (
    <div className="space-y-4">
      <PageHeader
        title="Treasury"
        description="Fowlex's Paystack balance beside the platform wallet that mirrors it, every wallet's ledger, and what Paystack keeps. The difference should be nothing."
        className="pb-0"
      />
      <PageTabs tabs={TABS} tab={tab} path="/treasury" />
    </div>
  );
  if (tab === "overview") return <TreasuryBoard header={header} />;
  return (
    <div className="space-y-6">
      {header}
      {tab === "ledger" ? <LedgerExplorer /> : <FeesPanel />}
    </div>
  );
}
