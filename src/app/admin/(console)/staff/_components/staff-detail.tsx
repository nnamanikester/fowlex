"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { PageHeader } from "@/components/kit/page-header";
import { Panel } from "@/components/kit/panel";
import { TableSkeleton } from "@/components/kit/skeletons";
import { Badge } from "@/components/ui/badge";
import { ADMIN_ROLE_LABELS } from "@/lib/admin/permissions";
import type { StaffDetail } from "@/lib/admin/staff";
import { type AuthError, authRequest } from "@/lib/auth/client";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

/**
 * One member of staff (plan step 7.10): their role and state, what the role lets them do, and their
 * latest actions in the console, sign-ins included. Changes are made from the People list.
 */
export function StaffDetailView({ id }: { id: string }) {
  const [member, setMember] = React.useState<StaffDetail | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  React.useEffect(() => {
    let live = true;
    authRequest<{ member: StaffDetail }>(`/api/staff/${id}`, "GET")
      .then((r) => live && setMember(r.member))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id]);

  const back = (
    <Link
      href="/staff"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-fg hover:underline"
    >
      <ArrowLeft className="size-4" aria-hidden />
      Staff
    </Link>
  );
  if (failure)
    return (
      <div className="space-y-4">
        {back}
        <FormAlert title={failure.message} />
      </div>
    );
  if (!member) return <TableSkeleton rows={6} columns={2} />;
  const role = ADMIN_ROLE_LABELS[member.role];
  return (
    <div className="space-y-6">
      {back}
      <PageHeader
        title={`${member.name}${member.isYou ? " (you)" : ""}`}
        description={member.email}
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone="brand">{role.label}</Badge>
            {member.status === "disabled" ? (
              <Badge tone="neutral">Turned off</Badge>
            ) : member.invited ? (
              <Badge tone="info">Invited</Badge>
            ) : (
              <Badge tone="success">Active</Badge>
            )}
            {!member.enrolled && <Badge tone="warning">No authenticator yet</Badge>}
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Panel label="What they can do" title="What they can do" description={role.about}>
          <ul className="space-y-1.5 text-sm text-fg">
            {member.can.map((c) => (
              <li key={c.action} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                {c.label}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-fg-muted">
            Last signed in {member.lastLoginAt ? when(member.lastLoginAt) : "never"}.
          </p>
        </Panel>
        <Panel label="Lately" title="Lately" description="Their latest 50 actions in the console, newest first." flush>
          {member.recent.length ? (
            <ul className="divide-y divide-line">
              {member.recent.map((r, i) => (
                <li key={`${r.at}-${i}`} className="px-5 py-3 text-sm">
                  <p className="font-semibold text-fg">
                    {r.label}
                    {r.businessId && (
                      <>
                        {" · "}
                        <Link
                          href={`/businesses/${r.businessId}`}
                          className="font-normal text-brand-fg hover:underline"
                        >
                          {r.businessName ?? "A business"}
                        </Link>
                      </>
                    )}
                  </p>
                  {r.reason && <p className="text-fg-muted">“{r.reason}”</p>}
                  <p className="text-xs text-fg-muted">{when(r.at)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Nothing yet" description="What they do in the console shows here." />
          )}
        </Panel>
      </div>
    </div>
  );
}
