import { Suspense } from "react";
import type { Metadata } from "next";

import { NotificationsPart, ProfilePart, SecurityPart } from "./_components/account-parts";
import { ListCardSkeleton, PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "My account" };

/**
 * The person's own account, in every business they work in: name, phone and photo, email,
 * password, phone notifications, and how they sign in (two-step, passkeys, devices).
 */
export default function AccountPage() {
  return (
    <>
      <PageHeader title="My account" description="You, your password, and how and where you're signed in." />
      <Suspense fallback={<ListCardSkeleton rows={3} />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const user = await requireUser();
  if (user.visit) return <p className="text-fg-muted">Only {user.name} can see and change their account.</p>;
  return (
    <div className="space-y-6">
      <Part fallback={<ListCardSkeleton rows={3} />} label="Your profile">
        <ProfilePart user={user} />
      </Part>
      <Part fallback={<ListCardSkeleton rows={2} />} label="Phone notifications">
        <NotificationsPart user={user} />
      </Part>
      <Part fallback={<ListCardSkeleton rows={3} />} label="How you sign in">
        <SecurityPart user={user} />
      </Part>
    </div>
  );
}
