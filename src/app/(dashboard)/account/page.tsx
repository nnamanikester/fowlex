import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton } from "../_components/require-permission";
import { EmailPanel, PasswordPanel, ProfilePanel } from "@/components/account/my-account";
import { PageHeader } from "@/components/kit";
import { NotificationsPanel } from "@/components/notify/notifications-panel";
import { SecurityView } from "@/components/two-step/security-view";
import { profileOf } from "@/lib/auth/account";
import { requireUser } from "@/lib/auth/current-user";
import { securityOf } from "@/lib/auth/self";
import { choicesOf } from "@/lib/notify/send";

export const metadata: Metadata = { title: "My account" };

/**
 * The person's own account, in every business they work in: name, phone and photo, email,
 * password, phone notifications, and how they sign in (two-step, passkeys, devices).
 */
export default function AccountPage() {
  return (
    <>
      <PageHeader title="My account" description="You, your password, and how and where you're signed in." />
      <Suspense fallback={<PageSkeleton />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const user = await requireUser();
  if (user.visit) return <p className="text-fg-muted">Only {user.name} can see and change their account.</p>;
  const [profile, security, notify] = await Promise.all([
    profileOf(user.accountId),
    securityOf(user),
    choicesOf(user.accountId, user.role),
  ]);
  return (
    <div className="space-y-6">
      <ProfilePanel profile={profile} />
      <EmailPanel profile={profile} />
      <PasswordPanel avoid={[profile.email, profile.name]} />
      <NotificationsPanel choices={notify} />
      <SecurityView data={security} />
    </div>
  );
}
