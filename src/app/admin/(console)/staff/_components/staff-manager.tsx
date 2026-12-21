"use client";

import * as React from "react";
import Link from "next/link";
import { MoreHorizontal, UserPlus } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { ConfirmDialog, ConfirmSheet, CopyButton, PageHeader } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Menu, MenuItem } from "@/components/ui/menu";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { ADMIN_ROLE_LABELS, ADMIN_ROLES, type AdminRole } from "@/lib/admin/permissions";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress, useLoaded, useSearchBox } from "@/components/tables/use-paged";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";

export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: "active" | "disabled";
  enrolled: boolean;
  invited: boolean;
  lastLoginAt: string | null;
  isYou: boolean;
};

const SIZE = 50;

type Pending =
  | { kind: "role"; member: StaffMember }
  | { kind: "off"; member: StaffMember }
  | { kind: "on"; member: StaffMember }
  | { kind: "reset"; member: StaffMember }
  | { kind: "password"; member: StaffMember };

const seen = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(
        new Date(iso),
      )
    : "Never";

function state(m: StaffMember) {
  if (m.status === "disabled") return <Badge>Turned off</Badge>;
  if (m.invited) return <Badge tone="info">Invited</Badge>;
  if (!m.enrolled) return <Badge tone="warning">No authenticator</Badge>;
  return <Badge tone="success">Active</Badge>;
}

/**
 * Fowlex's staff: who they are, their role, and whether they can sign in. Super admins add people
 * (each gets a one-time password, shown once), change roles, turn people off and back on, and reset
 * a lost authenticator. The server keeps at least one active super admin, whatever is asked.
 */
/** The People tab: everyone on the staff, adding someone, and each one's changes. */
export function StaffManager({ tabs }: { tabs?: React.ReactNode } = {}) {
  const { params, go } = useAddress();
  const page = pageIn(params);
  const q = params.get("q") ?? "";
  const url = `/api/staff?${new URLSearchParams({ page: String(page), size: String(SIZE), ...(q && { q }) })}`;
  const { data, stale, failure, reload: load } = useLoaded<Paged<StaffMember>>(url);
  const [search, setSearch] = useSearchBox(q, (next) => go({ q: next, page: undefined }));
  const [inviting, setInviting] = React.useState(false);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [issued, setIssued] = React.useState<{ name: string; password: string } | null>(null);

  /** Sends a change; a refusal is thrown on for the dialog to show. The list reloads after. */
  const send = async (path: string, method: "PATCH" | "DELETE", body?: unknown) => {
    await authRequest(path, method, body);
    await load();
  };

  const columns: Column<StaffMember>[] = [
    {
      id: "name",
      header: "Name",
      cell: (m) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold text-fg">
            <Link href={`/staff/${m.id}`} className="text-brand-fg hover:underline">
              {m.name}
            </Link>
            {m.isYou && <span className="font-normal text-fg-subtle"> (you)</span>}
          </span>
          <span className="block truncate text-xs text-fg-subtle">{m.email}</span>
        </span>
      ),
      sortValue: (m) => m.name,
      csv: (m) => m.name,
    },
    {
      id: "role",
      header: "Role",
      cell: (m) => ADMIN_ROLE_LABELS[m.role].label,
      sortValue: (m) => m.role,
      csv: (m) => m.role,
    },
    { id: "state", header: "Status", cell: state, csv: (m) => m.status },
    {
      id: "seen",
      header: "Last sign-in",
      cell: (m) => seen(m.lastLoginAt),
      sortValue: (m) => m.lastLoginAt ?? "",
      csv: (m) => m.lastLoginAt ?? "",
      hideBelow: "md",
    },
    {
      id: "actions",
      header: "",
      align: "right",
      cell: (m) => (
        <Menu
          label={`Change ${m.name}`}
          align="end"
          trigger={({ ref, ...props }) => (
            <button
              ref={ref}
              type="button"
              {...props}
              aria-label={`Change ${m.name}`}
              className="focus-ring grid size-9 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle hover:text-fg"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </button>
          )}
        >
          <MenuItem onSelect={() => setPending({ kind: "role", member: m })}>Change role</MenuItem>
          {m.enrolled && (
            <MenuItem onSelect={() => setPending({ kind: "reset", member: m })}>Reset sign-in methods</MenuItem>
          )}
          {!m.isYou && (
            <MenuItem onSelect={() => setPending({ kind: "password", member: m })}>Give a new password</MenuItem>
          )}
          {m.status === "active" ? (
            <MenuItem tone="danger" onSelect={() => setPending({ kind: "off", member: m })}>
              Turn off
            </MenuItem>
          ) : (
            <MenuItem onSelect={() => setPending({ kind: "on", member: m })}>Turn back on</MenuItem>
          )}
        </Menu>
      ),
      onPhone: true,
    },
  ];

  const member = pending?.member;
  return (
    <>
      <PageHeader
        title="Staff"
        description="Fowlex's own staff, who sign in to this console. Every change is in the audit log."
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlus className="size-4" aria-hidden />
            Add someone
          </Button>
        }
      />
      {tabs}
      {failure && <FormAlert title={failure.message} className="mb-4" />}
      {data ? (
        <div className={cn("space-y-3", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
          <DataTable
            label="Staff"
            rows={data.rows}
            columns={columns}
            getRowId={(m) => m.id}
            search={false}
            pageSize={SIZE}
            toolbar={
              <label className="relative block min-w-0 flex-1 sm:max-w-xs">
                <span className="sr-only">Search staff</span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or email"
                  className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                />
              </label>
            }
          />
          <ServerPager page={data.page} size={data.size} total={data.total} onPage={(p) => go({ page: p })} />
        </div>
      ) : (
        !failure && <p className="text-sm text-fg-muted">Loading the staff…</p>
      )}

      <InviteDialog open={inviting} onClose={() => setInviting(false)} onAdded={load} />
      {member && pending.kind === "role" && (
        <RoleDialog
          member={member}
          onClose={() => setPending(null)}
          onSave={(role) => send(`/api/staff/${member.id}`, "PATCH", { role })}
        />
      )}
      <ConfirmDialog
        open={pending?.kind === "off"}
        onOpenChange={(open) => !open && setPending(null)}
        title={`Turn off ${member?.name ?? ""}?`}
        description="They're signed out at once and can't sign in until someone turns them back on."
        confirmLabel="Turn off"
        onConfirm={() => send(`/api/staff/${member!.id}`, "PATCH", { status: "disabled" })}
      />
      <ConfirmDialog
        open={pending?.kind === "on"}
        onOpenChange={(open) => !open && setPending(null)}
        title={`Turn ${member?.name ?? ""} back on?`}
        description="They can sign in again with their password and authenticator."
        confirmLabel="Turn on"
        destructive={false}
        onConfirm={() => send(`/api/staff/${member!.id}`, "PATCH", { status: "active" })}
      />
      <ConfirmSheet
        open={pending?.kind === "reset"}
        onClose={() => setPending(null)}
        title={`Reset ${member?.name ?? ""}'s sign-in methods?`}
        consequences={[
          "Their authenticator app and passkeys stop working, and so do their recovery codes.",
          "They're signed out everywhere, and set up a passkey or an app at their next sign-in.",
        ]}
        confirmLabel="Reset sign-in methods"
        destructive
        onConfirm={(reason) => send(`/api/staff/${member!.id}/authenticator`, "DELETE", { reason })}
      />
      <ConfirmSheet
        open={pending?.kind === "password"}
        onClose={() => setPending(null)}
        title={`Give ${member?.name ?? ""} a new password?`}
        consequences={[
          "Their old password stops working at once, and they're signed out everywhere.",
          "You get a one-time password to pass on privately. At their next sign-in they choose their own and set up a passkey or an authenticator app again.",
        ]}
        confirmLabel="Make a one-time password"
        destructive
        onConfirm={async (reason) => {
          const who = member!;
          const { password } = await authRequest<{ password: string }>(`/api/staff/${who.id}/password`, "POST", {
            reason,
          });
          setPending(null);
          setIssued({ name: who.name, password });
          await load();
        }}
      />
      <Modal open={!!issued} onClose={() => setIssued(null)} title="Their one-time password">
        {issued && (
          <div className="space-y-5 p-5">
            <p className="text-[15px] leading-6 text-fg-muted">
              Send this to {issued.name} privately. It works once, and isn&apos;t shown again.
            </p>
            <div className="flex items-center gap-1 rounded-lg bg-surface-subtle py-1 pl-3 pr-1">
              <code className="min-w-0 flex-1 break-all font-mono text-sm text-fg">{issued.password}</code>
              <CopyButton value={issued.password} label="Copy the password" />
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setIssued(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function RoleDialog({
  member,
  onClose,
  onSave,
}: {
  member: StaffMember;
  onClose: () => void;
  onSave: (role: AdminRole) => Promise<void>;
}) {
  const [role, setRole] = React.useState<AdminRole>(member.role);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title={`${member.name}'s role`}>
      <form
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onSave(role);
            onClose();
          } catch (error) {
            setProblem(asProblem(error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {problem && <FormAlert title={problem} />}
        <Field id="role" label="Role" hint={ADMIN_ROLE_LABELS[role].about}>
          {(a11y) => (
            <Select {...a11y} value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>
              {ADMIN_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ADMIN_ROLE_LABELS[r].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={role === member.role}>
            Save role
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function InviteDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: () => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<AdminRole>("read_only");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<AuthError | null>(null);
  const [made, setMade] = React.useState<{ password: string } | null>(null);

  const close = () => {
    setName("");
    setEmail("");
    setRole("read_only");
    setProblem(null);
    setMade(null);
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title={made ? "Their one-time password" : "Add someone to the staff"}>
      {made ? (
        <div className="space-y-5 p-5">
          <p className="text-[15px] leading-6 text-fg-muted">
            Send this to {name} privately. It works once: at their first sign-in on this console they choose their own
            password and set up an authenticator app. It isn&apos;t shown again.
          </p>
          <div className="flex items-center gap-1 rounded-lg bg-surface-subtle py-1 pl-3 pr-1">
            <code className="min-w-0 flex-1 break-all font-mono text-sm text-fg">{made.password}</code>
            <CopyButton value={made.password} label="Copy the password" />
          </div>
          <div className="flex justify-end">
            <Button onClick={close}>Done</Button>
          </div>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-5 p-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setProblem(null);
            try {
              const result = await authRequest<{ password: string }>("/api/staff", "POST", {
                name: name.trim(),
                email: email.trim(),
                role,
              });
              setMade(result);
              await onAdded();
            } catch (error) {
              setProblem(error as AuthError);
            } finally {
              setBusy(false);
            }
          }}
        >
          {problem && !problem.field && <FormAlert title={problem.message} />}
          <Field id="staff-name" label="Name" error={problem?.field === "name" ? problem.message : null}>
            {(a11y) => <Input {...a11y} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
          </Field>
          <Field id="staff-email" label="Email" error={problem?.field === "email" ? problem.message : null}>
            {(a11y) => (
              <Input
                {...a11y}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            )}
          </Field>
          <Field id="staff-role" label="Role" hint={ADMIN_ROLE_LABELS[role].about}>
            {(a11y) => (
              <Select {...a11y} value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>
                {ADMIN_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ADMIN_ROLE_LABELS[r].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!name.trim() || !email.trim()}>
              Add and make a password
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
