"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, Check, ChevronRight } from "lucide-react";

import { AuthHeading, AuthLink, FormAlert } from "@/components/auth";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { MembershipChoice } from "@/lib/auth/memberships";
import { safeRedirect } from "@/lib/auth/paths";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";

/** Opens one of the person's businesses, then goes where they were headed (or its home page). */
export function useOpenBusiness() {
  const router = useRouter();
  const [opening, setOpening] = React.useState<string | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const open = async (id: string, redirect?: string | null) => {
    setOpening(id);
    setFailure(null);
    try {
      const { home } = await authRequest<{ home: string }>("/api/auth/choose", "POST", { membershipId: id });
      const next = safeRedirect(redirect);
      router.replace(next === "/" ? home : next);
      router.refresh();
    } catch (e) {
      setFailure(e as AuthError);
      setOpening(null);
    }
  };
  return { opening, failure, open };
}

/** The businesses someone works in, each with their role there: one tap opens it. */
export function ChooseBusiness({
  businesses,
  currentId = null,
}: {
  businesses: MembershipChoice[];
  currentId?: string | null;
}) {
  const params = useSearchParams();
  const { opening, failure, open } = useOpenBusiness();

  if (!businesses.length)
    return (
      <>
        <AuthHeading
          title="No business to open"
          description="Your account isn't in any business right now. Ask an owner to invite you or turn your account back on."
        />
        <AuthLink href="/auth/login">Back to sign in</AuthLink>
      </>
    );

  return (
    <>
      <AuthHeading title="Choose a business" description="You work in more than one. Which do you want to open?" />
      {failure && <FormAlert title={failure.message} className="mb-5" />}
      <ul className="space-y-2.5">
        {businesses.map((b) => {
          const current = b.id === currentId;
          return (
            <li key={b.id}>
              <button
                type="button"
                disabled={opening !== null}
                aria-current={current || undefined}
                onClick={() => void open(b.id, params.get("redirect"))}
                className={cn(
                  "focus-ring flex w-full items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors disabled:opacity-60",
                  current
                    ? "border-brand bg-brand-subtle"
                    : "border-line hover:border-line-strong hover:bg-surface-subtle",
                )}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-subtle text-fg-muted">
                  <Building2 className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-fg">{b.businessName}</span>
                  <span className="block text-xs text-fg-muted">
                    {opening === b.id ? "Opening…" : `${ROLE_LABELS[b.role]}${current ? " · open now" : ""}`}
                  </span>
                </span>
                {current ? (
                  <Check className="size-4 shrink-0 text-brand-fg" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
