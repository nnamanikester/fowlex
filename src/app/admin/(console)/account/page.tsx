import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { DevicesPart, SignInPart } from "./_components/account-parts";
import { NamePanel, PasswordPanel } from "./_components/staff-account";
import { PageHeader } from "@/components/kit/page-header";
import { Part } from "@/components/kit/part";
import { ListCardSkeleton } from "@/components/kit/skeletons";
import { requireAdminPage } from "@/lib/admin/guard";
import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin/session";

export const metadata: Metadata = { title: "My account" };

/**
 * A staff member's own account in the console: their name, password, passkeys, authenticator app
 * and recovery codes. A forgotten password is never reset by email: a super admin gives a new
 * one-time password from Staff.
 */
export default function AccountPage() {
  return (
    <>
      <PageHeader title="My account" description="Your name, your password, and how you sign in to the console." />
      <Suspense>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  await connection();
  const admin = await requireAdminPage();
  const claims = await verifyAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);
  return (
    <div className="space-y-6">
      <NamePanel name={admin.name} />
      <PasswordPanel />
      <Part fallback={<ListCardSkeleton rows={3} />} label="How you sign in">
        <SignInPart admin={admin} />
      </Part>
      <Part fallback={<ListCardSkeleton rows={2} />} label="Your devices">
        <DevicesPart admin={admin} sessionId={claims?.sessionId} />
      </Part>
    </div>
  );
}
