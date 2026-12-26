"use client";

import { Building2 } from "lucide-react";

import { TwoStepReset } from "../two-step-reset";
import { EmptyState } from "@/components/kit/empty-state";
import { Panel } from "@/components/kit/panel";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import type { BusinessProfile } from "@/lib/admin/business-profile";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { counted } from "@/lib/words";

export function PeopleTab({
  profile,
  businessId,
  onChange,
}: {
  profile: BusinessProfile;
  businessId: string;
  onChange: () => void;
}) {
  return (
    <>
      <Panel label="Farms" title="Farms" description="Each farm and its houses." flush>
        {profile.farms.length ? (
          <ul className="divide-y divide-line">
            {profile.farms.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="font-semibold text-fg">{f.name}</span>
                <span className="flex items-center gap-2 text-fg-muted">
                  {counted(f.houses, "house")}
                  {f.status !== "active" && <Badge>Closed</Badge>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Building2 />} title="No farms yet" description="Its owner adds them in setup." />
        )}
      </Panel>
      <Panel label="People" title="People" description="Everyone who works in it, and their role." flush>
        <ul className="divide-y divide-line">
          {profile.people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={p.name} size={32} src={p.photo} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-fg">{p.name}</span>
                  <span className="block truncate text-xs text-fg-subtle">{p.email}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge tone={p.role === "owner" ? "brand" : "neutral"}>{ROLE_LABELS[p.role as Role] ?? p.role}</Badge>
                {p.status !== "active" && <Badge tone="warning">Off</Badge>}
                {p.twoStep && <TwoStepReset businessId={businessId} person={p} onDone={onChange} />}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
