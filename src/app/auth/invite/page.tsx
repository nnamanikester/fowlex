import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { AcceptForm } from "./_components/accept-form";
import { AuthHeading, AuthLink, AuthShell } from "@/components/auth";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { previewInvite } from "@/lib/users/service";

export const metadata: Metadata = { title: "Join Fowlex" };

export default function InvitePage({ searchParams }: PageProps<"/auth/invite">) {
  return (
    <AuthShell>
      <Suspense>
        <Invite searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

const PROBLEMS = {
  invalid: "This invite link doesn't work. It may have been cancelled, or replaced by a newer one.",
  used: "This invite has already been accepted. Sign in instead.",
  expired: "This invite has expired. Ask whoever invited you to send a new one.",
};

async function Invite({ searchParams }: Pick<PageProps<"/auth/invite">, "searchParams">) {
  const { token } = await searchParams;
  // Whether it has expired depends on the time: check at request time, not while prerendering.
  await connection();
  const invite =
    typeof token === "string" && token
      ? await previewInvite(token)
      : { ok: false as const, reason: "invalid" as const };

  if (!invite.ok)
    return (
      <>
        <AuthHeading title="This invite can't be used" description={PROBLEMS[invite.reason]} />
        <AuthLink href="/auth/login">Go to sign in</AuthLink>
      </>
    );

  // Someone who already signs in to Fowlex (another business) joins with that account.
  const signedIn = invite.hasAccount ? await getCurrentUser().catch(() => null) : null;
  const asThem = signedIn?.email === invite.email;
  return (
    <>
      <AuthHeading
        title={`Join ${invite.businessName}`}
        description={
          <>
            {invite.invitedBy ?? "Someone"} invited <strong className="text-fg">{invite.email}</strong> as{" "}
            {ROLE_LABELS[invite.role].toLowerCase()}.{" "}
            {asThem
              ? "You're signed in as this email: join to open it."
              : invite.hasAccount
                ? "This email already signs in to Fowlex: enter its password to join."
                : "Set your name and a password to start."}
          </>
        }
      />
      <AcceptForm
        token={token as string}
        email={invite.email}
        mode={asThem ? "signed-in" : invite.hasAccount ? "existing" : "new"}
      />
    </>
  );
}
