import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { SecurityView } from "@/components/two-step/security-view";
import { requireUser } from "@/lib/auth/current-user";
import { securityOf } from "@/lib/auth/self";

export const metadata: Metadata = { title: "Security" };

/** The person's own sign-in: two-step, passkeys, the authenticator app, backup codes and devices. */
export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Security" description="How you sign in, and where you're signed in." />
      <Suspense fallback={<PageSkeleton />}>
        <Security />
      </Suspense>
    </>
  );
}

async function Security() {
  const user = await requireUser();
  if (user.visit)
    return <p className="text-fg-muted">Only {user.name} can see and change how they sign in.</p>;
  return <SecurityView data={await securityOf(user)} />;
}
