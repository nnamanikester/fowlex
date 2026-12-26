"use client";

import * as React from "react";
import Link from "next/link";
import { CircleDollarSign, Lock, NotebookPen, Users, Wallet } from "lucide-react";

import { type BillingData } from "../billing-section";
import { HabitsSection } from "../habits-section";
import { Panel } from "@/components/kit/panel";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline } from "@/components/kit/timeline";
import type { BusinessProfile, TimelineEntry } from "@/lib/admin/business-profile";
import { STATUS_LABELS } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import { counted } from "@/lib/words";

import { toEvents } from "./helpers";

export function OverviewTab({
  profile,
  billing,
  events,
  businessId,
}: {
  profile: BusinessProfile | null;
  billing: BillingData | null;
  events: TimelineEntry[] | null;
  businessId: string;
}) {
  const sub = billing?.subscription;
  const cards: { label: string; value: React.ReactNode; icon: React.ReactNode; href: string }[] = [
    {
      label: "Subscription",
      value: sub ? STATUS_LABELS[sub.status] : "None",
      icon: <CircleDollarSign />,
      href: `/businesses/${businessId}?tab=billing`,
    },
    {
      label: "Farms and people",
      value: profile
        ? `${counted(profile.farms.filter((f) => f.status === "active").length, "farm")} · ${counted(profile.people.length, "person", "people")}`
        : "…",
      icon: <Users />,
      href: `/businesses/${businessId}?tab=people`,
    },
    {
      label: "Wallet",
      value: profile ? formatNaira(profile.wallet.balance) : "…",
      icon: <Wallet />,
      href: `/businesses/${businessId}?tab=wallet`,
    },
    {
      label: "Support",
      value: profile ? `${profile.support.filter((s) => s.status !== "resolved").length} open` : "…",
      icon: <NotebookPen />,
      href: `/businesses/${businessId}?tab=support`,
    },
  ];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            scroll={false}
            className="focus-ring flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong"
          >
            <span
              className="grid size-9 place-items-center rounded-lg bg-brand-subtle text-brand-fg [&_svg]:size-4"
              aria-hidden
            >
              {c.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-fg-muted">{c.label}</span>
              <span className="block truncate font-semibold text-fg">{c.value}</span>
            </span>
          </Link>
        ))}
      </div>
      {profile?.withdrawals.frozen && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-warning-line bg-warning-subtle p-4 text-sm text-warning-fg"
        >
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Withdrawals are frozen by {profile.withdrawals.frozen.byName || "Fowlex"}:{" "}
            {profile.withdrawals.frozen.reason}
          </span>
        </div>
      )}
      {profile?.habits && <HabitsSection habits={profile.habits} />}
      <Panel
        label="Lately"
        title="Lately"
        description="The last few things that happened. The Timeline tab has them all."
      >
        {events ? <Timeline events={toEvents(events.slice(0, 6))} /> : <DetailSkeleton />}
      </Panel>
    </>
  );
}
