import { Suspense } from "react";
import type { Metadata } from "next";

import { SignInFlow } from "./_components/sign-in-flow";
import { AdminAuthShell } from "../_components/admin-auth-shell";

export const metadata: Metadata = { title: "Sign in" };

export default function AdminSignInPage() {
  return (
    <AdminAuthShell>
      <Suspense>
        <SignInFlow />
      </Suspense>
    </AdminAuthShell>
  );
}
