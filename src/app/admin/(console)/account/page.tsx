import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { AuthenticatorPanel, NamePanel, PasswordPanel } from "./_components/staff-account";
import { StaffPasskeys } from "./_components/staff-passkeys";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";
import { staffSecurity } from "@/lib/admin/passkeys";
import { adminDevicesOf } from "@/lib/admin/devices";
import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin/session";
import { DevicesPanel } from "@/components/two-step/devices-panel";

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
  const [security, devices] = await Promise.all([staffSecurity(admin), adminDevicesOf(admin.id, claims?.sessionId)]);
  return (
    <div className="space-y-6">
      <NamePanel name={admin.name} />
      <PasswordPanel />
      <StaffPasskeys data={security} />
      <AuthenticatorPanel on={security.authenticator} recoveryCodesLeft={security.recoveryCodesLeft} />
      <DevicesPanel
        devices={devices}
        base="/api/me/devices"
        description="Every browser signed in to the console as you."
      />
    </div>
  );
}
