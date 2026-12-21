import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { SignupFlow } from "./_components/signup-flow";
import { OnboardingShell } from "@/components/onboarding/flow";
import { SESSION_COOKIE, SIGNUP_COOKIE, verifySession, verifySignup } from "@/lib/auth/jwt";
import { INTERVALS, type SignupInterval } from "@/lib/onboarding/rules";
import { signupAccount, signupView } from "@/lib/onboarding/signup";
import { platformSettings } from "@/lib/billing/platform";
import { publicPlans } from "@/lib/plans/service";
import { sourceFromParams } from "@/lib/onboarding/source";

export const metadata: Metadata = { title: "Sign up", description: "Set up your farm business on Fowlex." };

/** The phone's keyboard shrinks the page, so the button at the bottom stays above it. */
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

/**
 * Signing up (6.1): the marketing site's buttons land here with the plan chosen
 * (`?plan=growth&interval=yearly`). Someone who already started carries on where they stopped.
 */
export default function SignupPage({ searchParams }: PageProps<"/auth/signup">) {
  return (
    <Suspense fallback={<OnboardingShell>{null}</OnboardingShell>}>
      <Signup searchParams={searchParams} />
    </Suspense>
  );
}

async function Signup({ searchParams }: Pick<PageProps<"/auth/signup">, "searchParams">) {
  await connection();
  const jar = await cookies();
  // Signed in already (the business is made): on with setting it up.
  if (await verifySession(jar.get(SESSION_COOKIE)?.value)) redirect("/setup");
  const account = await signupAccount(await verifySignup(jar.get(SIGNUP_COOKIE)?.value));
  const view = account ? await signupView(account._id) : null;
  const [query, plans, settings] = await Promise.all([searchParams, publicPlans(), platformSettings()]);
  const { plan, interval } = query;
  return (
    <SignupFlow
      view={view}
      plan={typeof plan === "string" ? plan : null}
      interval={INTERVALS.includes(interval as SignupInterval) ? (interval as SignupInterval) : null}
      plans={plans}
      vat={{ vatOn: settings.vatOn, vatRate: settings.vatRate }}
      source={sourceFromParams(query)}
    />
  );
}
