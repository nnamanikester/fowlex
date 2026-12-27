import { Suspense } from "react";

import { ShellFallback } from "./_components/shell-fallback";
import { BrandStyle } from "@/components/brand-style";
import { MaintenanceBanner, PaymentDueBanner, ReadOnlyBanner, TestModeBanner, VisitBanner } from "@/components/kit";
import { InstallBanner, ReportHomeScreen } from "@/components/install/install-banner";
import { OfflineReady } from "@/components/offline-ready";
import { DashboardShell } from "@/components/shell";
import { navFor } from "@/components/shell/nav";
import { requireUser } from "@/lib/auth/current-user";
import { paymentDueNow } from "@/lib/billing/subscriptions";
import { readOnlyOffer } from "@/lib/billing/offer";
import { ReadOnlyGate } from "@/components/read-only/read-only-gate";
import { can } from "@/lib/auth/permissions";
import { paletteFor } from "@/lib/brand/palette";
import { loadBatchSummaries, loadEntitlements, loadItems, loadSettings } from "@/lib/page-data";
import { appNameOf } from "@/lib/settings/rules";
import { pendingApprovals } from "@/lib/expenses/service";
import { waitingCountTotal } from "@/lib/inventory/counts";
import { paystackMode } from "@/lib/paystack/client";
import { maintenanceNow } from "@/lib/operations/service";
import { WorkspaceProvider } from "@/lib/workspace";
import { farmOptions } from "@/lib/farms/options";
import { canSeeAllFarms, farmsWithin } from "@/lib/farms/view";
import { membershipsOf } from "@/lib/auth/memberships";
import { farmIdsOf } from "@/lib/farms/service";
import { Notices } from "@/components/notices";
import { OnFarm } from "@/components/on-farm";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { TwoStepGate } from "@/components/two-step/gate";
import { LATER_COOKIE } from "@/lib/auth/two-step-state";
import { setupPending } from "@/lib/onboarding/setup";
import { Providers } from "@/providers";
import { OutboxOwnerIs } from "@/lib/offline/outbox";
import { FlowHost } from "@/components/flow/host";

/**
 * Every signed-in page sits in the shell. The session is read at request time, so it streams in
 * behind a Suspense boundary; the static frame shows meanwhile.
 */
export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <Suspense fallback={<ShellFallback />}>
        <SignedIn>{children}</SignedIn>
      </Suspense>
    </Providers>
  );
}

async function SignedIn({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { id, accountId, name, email, role, businessId, access, allFarms = false, onHomeScreen = false } = user;
  // A business that just signed up: its owners set it up first (staff who join never see setup).
  if (role === "owner" && (await setupPending(businessId))) redirect("/setup");
  // Owners and finance without two-step sign-in are asked to set it up, in place of the page: they
  // may say "Not now" (for a day) during their week's grace, and not after.
  const askTwoStep =
    user.twoStep && (user.twoStep === "due" || !(await cookies()).get(LATER_COOKIE))
      ? { state: user.twoStep, until: user.twoStepUntil ?? null }
      : null;
  // Every farm in view: the batches and the stock of each of them.
  const inView = await farmIdsOf(user);
  const each = <T,>(load: (farmId: string) => Promise<T[]>) =>
    Promise.all(inView.map(load)).then((lists) => lists.flat());
  // Each farm's batches; with every farm in view, each says which farm it's on.
  const batchesInView = async () => {
    const [lists, named] = await Promise.all([
      Promise.all(inView.map((f) => loadBatchSummaries(f))),
      inView.length > 1 ? farmOptions(businessId) : [],
    ]);
    return lists.flatMap((list, i) => {
      const farm = named.find((f) => f.id === inView[i]);
      return farm ? list.map((b) => ({ ...b, farm: { id: farm.id, name: farm.name } })) : list;
    });
  };
  // The batches the switcher offers; roles that can't see batches get none.
  const [batches, items, waiting, settings, counts, farms, businesses, entitlements, offer, due, maintenance] =
    await Promise.all([
      can(role, "batch.read") ? batchesInView() : [],
      can(role, "inventory.read") ? each(loadItems) : [],
      can(role, "expense.approve") ? pendingApprovals(businessId) : 0,
      loadSettings(businessId),
      // Store counts waiting for someone who can put the stock right.
      can(role, "inventory.write")
        ? Promise.all(inView.map(waitingCountTotal)).then((n) => n.reduce((a, b) => a + b, 0))
        : 0,
      farmOptions(businessId),
      membershipsOf(accountId),
      loadEntitlements(businessId),
      readOnlyOffer(businessId),
      paymentDueNow(businessId),
      maintenanceNow(),
    ]);
  // Items at or under their reorder level on Inventory; expenses waiting for an owner on Expenses.
  // Running low, or used and never bought: either needs a purchase.
  const low = items.filter((i) => !i.archived && (i.low || i.onHand < 0)).length + counts;
  const badges =
    low || waiting ? { ...(low && { "/inventory": low }), ...(waiting && { "/expenses": waiting }) } : undefined;
  // Anyone who sees money is told when it isn't real. A business that only reads (its subscription
  // isn't paid) is told that first: it's the one thing to do.
  const mode = paystackMode();
  // Fowlex's support looking as this business says so first, the whole time.
  const banner = user.visit ? (
    <VisitBanner byName={user.visit.byName} readOnly={user.visit.readOnly} endsAt={user.visit.endsAt} />
  ) : maintenance ? (
    <MaintenanceBanner message={maintenance.message} until={maintenance.until} />
  ) : offer ? (
    <ReadOnlyBanner canPay={can(role, "settings.manage")} reason={offer.reason} />
  ) : due ? (
    <PaymentDueBanner canPay={can(role, "settings.manage")} due={due} />
  ) : can(role, "expense.read") && (mode === "test" || mode === "simulated") ? (
    <TestModeBanner simulated={mode === "simulated"} />
  ) : undefined;
  return (
    <WorkspaceProvider
      me={{
        id,
        name,
        email,
        role,
        onHomeScreen,
        photo: user.photoAt ? `/api/users/${id}/photo?v=${new Date(user.photoAt).getTime()}` : null,
      }}
      businessId={businessId}
      farmName={appNameOf(settings)}
      farms={farmsWithin(access, farms)}
      farmId={user.farmId}
      allFarms={allFarms}
      canSeeAll={canSeeAllFarms(role, access)}
      businesses={businesses}
      batches={batches}
      badges={badges}
      features={entitlements.features}
      paused={entitlements.paused}
    >
      {/* Saves waiting on this phone: only this person's, in this business, are shown and sent. */}
      <OutboxOwnerIs
        accountId={accountId}
        businessId={businessId}
        farmId={allFarms || user.noFarm ? null : user.farmId}
      />
      <BrandStyle palette={paletteFor(settings, entitlements)} />
      <OfflineReady paths={navFor(role).flatMap((g) => g.items.map((i) => i.href))} />
      <ReportHomeScreen known={onHomeScreen} />
      {/* Add what a flow picks where it's picked, and open an expense, invoice or contract from any screen (useFlows). */}
      <FlowHost
        allowed={(
          [
            "customer.write",
            "supplier.write",
            "inventory.write",
            "settings.manage",
            "people.write",
            "batch.write",
            "expense.write",
            "invoice.write",
            "contract.write",
          ] as const
        ).filter((p) => can(role, p))}
        termsDays={settings.paymentTermsDays}
        density={settings.stockingDensity}
      >
        {/* No farm in particular, until something on the page says whose it is. */}
        <OnFarm farmId={null}>
          {/* A business that didn't pay: the plans on each page, then views only. */}
          <ReadOnlyGate offer={offer} canPay={can(role, "settings.manage")} waiting={!!askTwoStep}>
            <DashboardShell banner={banner} nudge={<InstallBanner />}>
              <Notices />
              {askTwoStep ? <TwoStepGate state={askTwoStep.state} until={askTwoStep.until} /> : children}
            </DashboardShell>
          </ReadOnlyGate>
        </OnFarm>
      </FlowHost>
    </WorkspaceProvider>
  );
}
