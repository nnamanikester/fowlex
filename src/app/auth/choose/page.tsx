import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { ChooseBusiness } from "./_components/choose-business";
import { AuthHeading, AuthLink, AuthShell } from "@/components/auth";
import { choosingAccount, membershipsOf } from "@/lib/auth/memberships";

export const metadata: Metadata = { title: "Choose a business" };

/** After signing in, for someone in more than one business: which one to open. */
export default function ChoosePage() {
  return (
    <AuthShell>
      <Suspense>
        <Choose />
      </Suspense>
    </AuthShell>
  );
}

async function Choose() {
  // Who is choosing is in this request's cookies.
  await connection();
  const choosing = await choosingAccount();
  if (!choosing)
    return (
      <>
        <AuthHeading title="Sign in first" description="Sign in, then choose the business to open." />
        <AuthLink href="/auth/login">Go to sign in</AuthLink>
      </>
    );
  const businesses = await membershipsOf(choosing.accountId);
  return <ChooseBusiness businesses={businesses} currentId={choosing.currentId} />;
}
