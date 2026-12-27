import { EmailPanel, PasswordPanel, ProfilePanel } from "@/components/account/my-account";
import { NotificationsPanel } from "@/components/notify/notifications-panel";
import { SecurityView } from "@/components/two-step/security-view";
import { profileOf } from "@/lib/auth/account";
import type { CurrentUser } from "@/lib/auth/current-user";
import { securityOf } from "@/lib/auth/self";
import { choicesOf } from "@/lib/notify/send";

/**
 * My account's parts (17.10): the profile (name, photo, email and password) first; phone
 * notifications, and the sign-in methods and devices, each load on their own.
 */
type Props = { user: CurrentUser };

export async function ProfilePart({ user }: Props) {
  const profile = await profileOf(user.accountId);
  return (
    <>
      <ProfilePanel profile={profile} />
      <EmailPanel profile={profile} />
      <PasswordPanel avoid={[profile.email, profile.name]} />
    </>
  );
}

export async function NotificationsPart({ user }: Props) {
  return <NotificationsPanel choices={await choicesOf(user.accountId, user.role)} />;
}

export async function SecurityPart({ user }: Props) {
  return <SecurityView data={await securityOf(user)} />;
}
