"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Crown, MailPlus, MoreHorizontal, Power, RotateCw, UserPlus, Warehouse, X } from "lucide-react";
import { toast } from "sonner";

import { FarmsCard, InviteFlow } from "./invite-flow";
import { ConfirmDialog, Panel } from "@/components/kit";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { apiRequest } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import type { FarmAccess } from "@/lib/farms/view";
import type { TeamChoice } from "@/lib/onboarding/rules";
import type { Team } from "@/lib/users/service";
import { useBusinessName } from "@/lib/workspace";
import { useOnline } from "@/lib/offline/online";

const INVITE_NEEDS_SIGNAL = "Needs a signal. An invite reaches someone else at once, so it goes with a signal.";

type TeamRole = Team["users"][number]["role"];
type Member = Team["users"][number];

const ROLE_ORDER: TeamRole[] = ["owner", "manager", "finance", "sales", "staff"];

/** What most of the team (owners aside) does: someone new usually does it too. Farm hands to start. */
export function usualRole(users: Pick<Member, "role">[]): TeamChoice {
  const counts = new Map<TeamChoice, number>();
  for (const u of users) if (u.role !== "owner") counts.set(u.role, (counts.get(u.role) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "staff";
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const when = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : "Never");

/** Who can sign in, what each can do, and who's still to join. Owners only. */
export function TeamManager({ team }: { team: Team }) {
  const router = useRouter();
  const businessName = useBusinessName();
  const [inviting, setInviting] = React.useState(false);
  // An invite reaches someone else at once: it waits for a signal (docs/offline.md).
  const online = useOnline();
  const [turningOff, setTurningOff] = React.useState<Member | null>(null);
  const [placing, setPlacing] = React.useState<Member | null>(null);
  // With one farm there's nothing to choose: everyone works on it (and on the next one).
  const choosesFarms = team.farms.length > 1;

  const action = useAction();
  const run = (fn: () => Promise<unknown>, success: string) =>
    action.run(fn, { progress: "Saving…", success, onSuccess: () => router.refresh() });

  const setMember = (
    member: Member,
    change: { role?: TeamRole; status?: "active" | "disabled" } & Partial<FarmAccess>,
    success: string,
  ) => run(() => apiRequest(`/api/users/${member.id}`, "PATCH", change), success);

  return (
    <div className="space-y-6">
      <Panel
        title="People"
        description={
          businessName
            ? `Everyone who can sign in to ${businessName}, and the farms each works on.`
            : "Everyone who can sign in, and the farms each works on."
        }
        actions={
          <Button
            size="sm"
            disabled={!online}
            reason={online ? undefined : INVITE_NEEDS_SIGNAL}
            onClick={() => setInviting(true)}
          >
            <UserPlus /> Invite someone
          </Button>
        }
        flush
      >
        <ul className="divide-y divide-line">
          {team.users.map((member) => (
            <li key={member.id} className="flex items-center gap-3 px-5 py-3.5">
              <Avatar name={member.name} size={36} src={member.photo} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 font-semibold text-fg">
                  <span className="truncate">{member.name}</span>
                  {member.isYou && <span className="text-xs font-medium text-fg-subtle">You</span>}
                </span>
                <span className="block truncate text-xs text-fg-subtle">
                  {member.email} · last signed in {when(member.lastLoginAt)}
                </span>
                {choosesFarms && (
                  <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-fg-muted">
                    <Warehouse className="size-3 shrink-0" aria-hidden />
                    <span className="truncate">{member.farms}</span>
                  </span>
                )}
              </span>
              {member.status === "disabled" && <Badge>Turned off</Badge>}
              <Badge tone={member.role === "owner" ? "brand" : "neutral"}>
                {member.role === "owner" && <Crown className="size-3" aria-hidden />}
                {ROLE_LABELS[member.role]}
              </Badge>
              {member.isYou ? (
                <span className="size-9" aria-hidden />
              ) : (
                <Menu
                  label={`Manage ${member.name}`}
                  align="end"
                  trigger={({ ref, ...props }) => (
                    <Button ref={ref} variant="ghost" size="icon" aria-label={`Manage ${member.name}`} {...props}>
                      <MoreHorizontal />
                    </Button>
                  )}
                >
                  <MenuLabel>Role</MenuLabel>
                  {ROLE_ORDER.filter((r) => r !== member.role).map((role) => (
                    <MenuItem
                      changes
                      key={role}
                      onSelect={() =>
                        void setMember(member, { role }, `${member.name} is now ${ROLE_LABELS[role].toLowerCase()}.`)
                      }
                    >
                      Make {ROLE_LABELS[role].toLowerCase()}
                    </MenuItem>
                  ))}
                  {choosesFarms && (
                    <>
                      <MenuSeparator />
                      <MenuItem changes icon={<Warehouse />} onSelect={() => setPlacing(member)}>
                        Change farms
                      </MenuItem>
                    </>
                  )}
                  <MenuSeparator />
                  {member.status === "active" ? (
                    <MenuItem icon={<Power />} tone="danger" onSelect={() => setTurningOff(member)}>
                      Turn off account
                    </MenuItem>
                  ) : (
                    <MenuItem
                      changes
                      icon={<Power />}
                      onSelect={() => void setMember(member, { status: "active" }, `${member.name} can sign in again.`)}
                    >
                      Turn account back on
                    </MenuItem>
                  )}
                </Menu>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      {team.invites.length > 0 && (
        <Panel title="Waiting to join" description="Invite links work once, for seven days." flush>
          <ul className="divide-y divide-line">
            {team.invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-3 px-5 py-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-subtle text-fg-subtle">
                  <MailPlus className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block truncate font-semibold text-fg">{invite.email}</span>
                  <span className="block truncate text-xs text-fg-subtle">
                    Sent {when(invite.sentAt)}
                    {invite.invitedBy && <> by {invite.invitedBy}</>}
                  </span>
                </span>
                {invite.expired && <Badge tone="warning">Expired</Badge>}
                {choosesFarms && <Badge>{invite.farms}</Badge>}
                <Badge>{ROLE_LABELS[invite.role]}</Badge>
                <Menu
                  label={`Manage invite for ${invite.email}`}
                  align="end"
                  trigger={({ ref, ...props }) => (
                    <Button
                      ref={ref}
                      variant="ghost"
                      size="icon"
                      aria-label={`Manage invite for ${invite.email}`}
                      {...props}
                    >
                      <MoreHorizontal />
                    </Button>
                  )}
                >
                  <MenuItem
                    changes
                    icon={<RotateCw />}
                    onSelect={() =>
                      void run(
                        () => apiRequest(`/api/users/invites/${invite.id}/resend`, "POST"),
                        `A new link is on its way to ${invite.email}.`,
                      )
                    }
                  >
                    Resend invite
                  </MenuItem>
                  <MenuItem
                    icon={<X />}
                    tone="danger"
                    onSelect={() =>
                      void run(
                        () => apiRequest(`/api/users/invites/${invite.id}`, "DELETE"),
                        `The invite for ${invite.email} is cancelled.`,
                      )
                    }
                  >
                    Cancel invite
                  </MenuItem>
                </Menu>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {placing && (
        <FarmsCard
          key={placing.id}
          name={placing.name}
          farms={team.farms}
          initial={placing.access}
          onClose={() => setPlacing(null)}
          onSave={async (access) => {
            await setMember(placing, access, `${placing.name}'s farms are saved.`);
            setPlacing(null);
          }}
        />
      )}

      {inviting && (
        <InviteFlow
          farms={team.farms}
          usualRole={usualRole(team.users)}
          onClose={() => setInviting(false)}
          onSent={(email) => {
            setInviting(false);
            toast.success(`Invite sent to ${email}.`);
            router.refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={turningOff !== null}
        onOpenChange={(open) => !open && setTurningOff(null)}
        title={`Turn off ${turningOff?.name ?? ""}'s account?`}
        description="They're signed out everywhere at once and can't sign in until you turn it back on. Nothing they recorded is lost."
        confirmLabel="Turn off account"
        onConfirm={async () => {
          if (turningOff)
            await setMember(turningOff, { status: "disabled" }, `${turningOff.name} can no longer sign in.`);
        }}
      />
    </div>
  );
}
