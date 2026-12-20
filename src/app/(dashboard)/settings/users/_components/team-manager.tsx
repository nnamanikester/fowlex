"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Crown, MailPlus, MoreHorizontal, Power, RotateCw, UserPlus, Warehouse, X } from "lucide-react";
import { toast } from "sonner";

import { Field, FormAlert } from "@/components/auth";
import { ConfirmDialog, Panel } from "@/components/kit";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { Modal } from "@/components/ui/modal";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import type { FarmAccess, FarmOption } from "@/lib/farms/view";
import type { Team } from "@/lib/users/service";
import { cn } from "@/lib/utils";
import { useBusinessName } from "@/lib/workspace";

type TeamRole = Team["users"][number]["role"];
type Member = Team["users"][number];

const ROLE_HELP: Record<TeamRole, string> = {
  owner: "Everything, including payouts, approvals, payroll runs and settings.",
  manager: "Runs the farm day to day: batches, stock, sales, expenses and payroll drafts.",
  finance: "Keeps the books: records expenses, and sees everything about money without changing it.",
  sales: "Runs customers, contracts, sales and invoices, and sees the birds and stock to sell.",
  staff: "Logs the daily numbers and sees batches and stock. No money.",
};
const ROLE_ORDER: TeamRole[] = ["owner", "manager", "finance", "sales", "staff"];

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const when = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : "Never");

/** Who can sign in, what each can do, and who's still to join. Owners only. */
export function TeamManager({ team }: { team: Team }) {
  const router = useRouter();
  const businessName = useBusinessName();
  const [inviting, setInviting] = React.useState(false);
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
          <Button size="sm" onClick={() => setInviting(true)}>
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

      <FarmsDialog
        member={placing}
        farms={team.farms}
        onClose={() => setPlacing(null)}
        onSave={async (member, access) => {
          await setMember(member, access, `${member.name}'s farms are saved.`);
          setPlacing(null);
        }}
      />

      <InviteDialog
        farms={team.farms}
        open={inviting}
        onClose={() => setInviting(false)}
        onSent={(email) => {
          setInviting(false);
          toast.success(`Invite sent to ${email}.`);
          router.refresh();
        }}
      />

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

const EVERY_FARM: FarmAccess = { allFarms: true, farmIds: [] };

/**
 * Which farms someone works on, with the same role on each: every farm (and any added later), or
 * the ones ticked. Only asked when the business has more than one farm.
 */
export function FarmChoice({
  farms,
  value,
  onChange,
}: {
  farms: FarmOption[];
  value: FarmAccess;
  onChange: (access: FarmAccess) => void;
}) {
  if (farms.length < 2) return null;
  const tick = (id: string, on: boolean) => {
    const ids = on ? [...value.farmIds, id] : value.farmIds.filter((f) => f !== id);
    onChange({ allFarms: false, farmIds: farms.filter((f) => ids.includes(f.id)).map((f) => f.id) });
  };
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-semibold text-fg">Farms</legend>
      <p className="-mt-1 mb-2 text-xs text-fg-muted">Their role is the same on every farm they work on.</p>
      <div role="radiogroup" aria-label="Farms" className="grid grid-cols-2 gap-2">
        {[
          { all: true, label: "All farms", help: "Every farm, and new ones too" },
          { all: false, label: "Chosen farms", help: "Only the farms ticked" },
        ].map((o) => (
          <label
            key={o.label}
            className={cn(
              "flex cursor-pointer gap-2.5 rounded-xl border px-3 py-2.5 transition-colors focus-within:ring-4 focus-within:ring-brand/15",
              value.allFarms === o.all ? "border-brand bg-brand-subtle" : "border-line hover:border-line-strong",
            )}
          >
            <input
              type="radio"
              name="farm-access"
              checked={value.allFarms === o.all}
              onChange={() => onChange(o.all ? EVERY_FARM : { allFarms: false, farmIds: value.farmIds })}
              className="mt-1 accent-[rgb(var(--brand))]"
            />
            <span>
              <span className="block text-sm font-semibold text-fg">{o.label}</span>
              <span className="block text-xs text-fg-muted">{o.help}</span>
            </span>
          </label>
        ))}
      </div>
      {!value.allFarms && (
        <ul className="space-y-1.5 pt-1">
          {farms.map((f) => (
            <li key={f.id}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-subtle">
                <input
                  type="checkbox"
                  checked={value.farmIds.includes(f.id)}
                  onChange={(e) => tick(f.id, e.target.checked)}
                  className="size-4 accent-[rgb(var(--brand))]"
                />
                <span className="font-medium text-fg">{f.name}</span>
                {f.state && <span className="text-xs text-fg-subtle">{f.state}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

/** Ready to send: every farm, or at least one farm ticked. */
const chosen = (access: FarmAccess) => access.allFarms || access.farmIds.length > 0;

function FarmsDialog({
  member,
  farms,
  onClose,
  onSave,
}: {
  member: Member | null;
  farms: FarmOption[];
  onClose: () => void;
  onSave: (member: Member, access: FarmAccess) => Promise<void>;
}) {
  const [access, setAccess] = React.useState<FarmAccess>(EVERY_FARM);
  const [busy, setBusy] = React.useState(false);
  // Each opening starts from the member's farms: reset while rendering, not in an effect.
  const [shown, setShown] = React.useState<Member | null>(null);
  if (member !== shown) {
    setShown(member);
    if (member) setAccess(member.access);
  }

  return (
    <Modal open={member !== null} onClose={() => !busy && onClose()} title={`${member?.name ?? ""}'s farms`}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!member) return;
          setBusy(true);
          try {
            await onSave(member, access);
          } finally {
            setBusy(false);
          }
        }}
      >
        <FarmChoice farms={farms} value={access} onChange={setAccess} />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!chosen(access)} reason="Tick at least one farm.">
            Save farms
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function InviteDialog({
  farms,
  open,
  onClose,
  onSent,
}: {
  farms: FarmOption[];
  open: boolean;
  onClose: () => void;
  onSent: (email: string) => void;
}) {
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<TeamRole>("staff");
  const [access, setAccess] = React.useState<FarmAccess>(EVERY_FARM);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  // Each opening starts empty: reset while rendering, not in an effect.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setEmail("");
      setRole("staff");
      setAccess(EVERY_FARM);
      setFailure(null);
    }
  }

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="Invite someone">
      <form
        noValidate
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setFailure(null);
          try {
            await apiRequest("/api/users/invites", "POST", { email: email.trim(), role, ...access });
            onSent(email.trim());
          } catch (error) {
            setFailure(error as AuthError);
          } finally {
            setBusy(false);
          }
        }}
      >
        {failure && <FormAlert title={failure.message} />}
        <Field
          id="invite-email"
          label="Email"
          hint="We'll email them a link to join. Someone new sets a name and password; someone already on Fowlex uses theirs."
        >
          {(a11y) => (
            <Input
              {...a11y}
              type="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="musa@fowlex.com"
            />
          )}
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-semibold text-fg">Role</legend>
          {ROLE_ORDER.map((r) => (
            <label
              key={r}
              className={cn(
                "flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3 transition-colors focus-within:ring-4 focus-within:ring-brand/15",
                role === r ? "border-brand bg-brand-subtle" : "border-line hover:border-line-strong",
              )}
            >
              <input
                type="radio"
                name="role"
                value={r}
                checked={role === r}
                onChange={() => setRole(r)}
                className="mt-1 accent-[rgb(var(--brand))]"
              />
              <span>
                <span className="block text-sm font-semibold text-fg">{ROLE_LABELS[r]}</span>
                <span className="block text-xs text-fg-muted">{ROLE_HELP[r]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <FarmChoice farms={farms} value={access} onChange={setAccess} />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            loading={busy}
            disabled={!email.trim() || !chosen(access)}
            reason={email.trim() ? "Tick at least one farm." : "Type their email first."}
          >
            Send invite
          </Button>
        </div>
      </form>
    </Modal>
  );
}
