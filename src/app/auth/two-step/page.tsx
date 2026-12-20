import { Suspense } from "react";
import type { Metadata } from "next";

import { TwoStepForm } from "./_components/two-step-form";
import { AuthShell } from "@/components/auth";

export const metadata: Metadata = { title: "Confirm it's you" };

/** The second step of signing in, after the password: a passkey, a code, or a backup code. */
export default function TwoStepPage() {
  return (
    <AuthShell>
      <Suspense>
        <TwoStepForm />
      </Suspense>
    </AuthShell>
  );
}
