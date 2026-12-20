import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { StaffPasskeys } from "./_components/staff-passkeys";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";
import { staffSecurity } from "@/lib/admin/passkeys";

export const metadata: Metadata = { title: "Security" };

/** A staff member's own way in to the console: their passkeys, beside the authenticator app. */
export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Security" description="How you sign in to the console." />
      <Suspense>
        <Security />
      </Suspense>
    </>
  );
}

async function Security() {
  await connection();
  const admin = await requireAdminPage();
  return <StaffPasskeys data={await staffSecurity(admin)} />;
}
