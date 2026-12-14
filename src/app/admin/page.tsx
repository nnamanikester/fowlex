import { Suspense } from "react";
import { connection } from "next/server";

import { SignOutButton } from "./_components/sign-out-button";
import { AdminAuthShell } from "./_components/admin-auth-shell";
import { AuthHeading } from "@/components/auth";
import { requireAdminPage } from "@/lib/admin/guard";

/** The console's home. Its shell and the company's numbers come later (2.4, phase 7). */
export default function AdminHomePage() {
  return (
    <AdminAuthShell>
      <Suspense>
        <Welcome />
      </Suspense>
    </AdminAuthShell>
  );
}

async function Welcome() {
  // Per request, never prerendered: the session's clock is read now.
  await connection();
  const admin = await requireAdminPage();
  return (
    <>
      <AuthHeading title={`Welcome, ${admin.name}`} description="You're signed in to Fowlex Admin." />
      <SignOutButton />
    </>
  );
}
