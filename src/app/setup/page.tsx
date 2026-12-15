import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";

import { SetupFlow } from "./_components/setup-flow";
import { OnboardingShell } from "@/components/onboarding/flow";
import { requireUser } from "@/lib/auth/current-user";
import { setupPending, setupView } from "@/lib/onboarding/setup";

export const metadata: Metadata = { title: "Set up your farm" };

/** The phone's keyboard shrinks the page, so the button at the bottom stays above it. */
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

/**
 * Setting up a business that just signed up (6.3): its owners come here from any dashboard page
 * until the farm and its houses are in. Everyone else, and a business set up already, goes home.
 */
export default function SetupPage() {
  return (
    <Suspense fallback={<OnboardingShell>{null}</OnboardingShell>}>
      <Setup />
    </Suspense>
  );
}

async function Setup() {
  const user = await requireUser();
  if (user.role !== "owner" || !(await setupPending(user.businessId))) redirect("/");
  return <SetupFlow view={await setupView(user)} />;
}
