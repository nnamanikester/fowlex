"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Pencil, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { BackupCodes } from "./backup-codes";
import { DevicesPanel } from "./devices-panel";
import { PasswordPrompt } from "./password-prompt";
import { TwoStepSetup } from "./setup";
import { QuestionSheet, TextStep } from "@/components/flow";
import { Panel } from "@/components/kit/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DeviceView } from "@/lib/auth/devices";
import { usePasskeysWork } from "@/lib/auth/passkey-client";
import { WHY } from "@/lib/offline/online-only";

export type SecurityData = {
  required: boolean;
  on: boolean;
  authenticator: boolean;
  passkeys: { id: string; name: string; createdAt: string; lastUsedAt: string | null; synced: boolean }[];
  backupCodesLeft: number;
  devices: DeviceView[];
};

const when = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
});
const at = (iso: string) => when.format(new Date(iso));

type Pending =
  | { kind: "add" }
  | { kind: "authenticator" }
  | { kind: "remove-passkey"; id: string; name: string }
  | { kind: "remove-authenticator" }
  | { kind: "new-codes" }
  | { kind: "rename"; id: string; name: string };

/**
 * The person's Security page: whether two-step sign-in is on (and whether their role needs it),
 * their passkeys (add, rename, remove, when each was last used), their authenticator app, backup
 * codes, and every device signed in, each one signed out from here, or all but this one.
 */
export function SecurityView({ data }: { data: SecurityData }) {
  const router = useRouter();
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [codes, setCodes] = React.useState<string[] | null>(null);
  const canPasskey = usePasskeysWork();

  const refresh = () => router.refresh();
  const close = () => setPending(null);
  const strong = data.passkeys.length + (data.authenticator ? 1 : 0);
  return (
    <div className="space-y-6">
      <Panel
        label="Two-step sign-in"
        title="Two-step sign-in"
        description={
          data.required
            ? "You can move money, so signing in takes a second step: a passkey, or a code from an app."
            : "A second step when you sign in, so a password alone can't open your account."
        }
        actions={
          data.on ? (
            <Badge tone="success" dot>
              On
            </Badge>
          ) : (
            <Badge tone="warning" dot>
              Off
            </Badge>
          )
        }
      >
        {!data.on && (
          <Button needsSignal={WHY.identity} onClick={() => setPending({ kind: "add" })}>
            <ShieldCheck className="size-4" aria-hidden />
            Turn on two-step sign-in
          </Button>
        )}
        {data.on && (
          <p className="text-sm text-fg-muted">
            {data.backupCodesLeft
              ? `${data.backupCodesLeft} backup code${data.backupCodesLeft === 1 ? "" : "s"} left, for a lost phone.`
              : "No backup codes left. Make new ones so a lost phone never locks you out."}{" "}
            <button
              type="button"
              className="focus-ring rounded-sm font-semibold text-brand-fg hover:underline"
              onClick={() => setPending({ kind: "new-codes" })}
            >
              Make new backup codes
            </button>
          </p>
        )}
      </Panel>

      <Panel
        label="Passkeys"
        title="Passkeys"
        description="Sign in with your fingerprint, face or phone PIN. A passkey is both steps at once."
        actions={
          canPasskey && (
            <Button
              variant="secondary"
              size="sm"
              needsSignal={WHY.identity}
              onClick={() => setPending({ kind: "add" })}
            >
              <KeyRound className="size-4" aria-hidden />
              Add a passkey
            </Button>
          )
        }
        flush
      >
        {data.passkeys.length ? (
          <ul className="divide-y divide-line">
            {data.passkeys.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-fg">{p.name}</span>
                  <span className="block text-xs text-fg-subtle">
                    Added {at(p.createdAt)} · {p.lastUsedAt ? `Last used ${at(p.lastUsedAt)}` : "Not used yet"}
                    {p.synced && " · Synced"}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Rename ${p.name}`}
                    onClick={() => setPending({ kind: "rename", id: p.id, name: p.name })}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setPending({ kind: "remove-passkey", id: p.id, name: p.name })}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-fg-muted">
            {canPasskey ? "No passkeys yet." : "This browser can't use passkeys. Try your phone's browser."}
          </p>
        )}
      </Panel>

      <Panel
        label="Authenticator app"
        title="Authenticator app"
        description="A 6-digit code from an app like Google Authenticator, new every 30 seconds."
        actions={
          data.authenticator ? (
            <Button
              variant="secondary"
              size="sm"
              needsSignal={WHY.identity}
              onClick={() => setPending({ kind: "remove-authenticator" })}
            >
              Remove
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              needsSignal={WHY.identity}
              onClick={() => setPending({ kind: "authenticator" })}
            >
              <Smartphone className="size-4" aria-hidden />
              Set up
            </Button>
          )
        }
      >
        <p className="text-sm text-fg-muted">{data.authenticator ? "Set up and in use." : "Not set up."}</p>
      </Panel>

      <DevicesPanel
        devices={data.devices}
        base="/api/account/devices"
        description="Every phone and computer signed in to your account, in any business."
      />

      <Modal
        open={pending?.kind === "add" || pending?.kind === "authenticator"}
        onClose={close}
        title={pending?.kind === "authenticator" ? "Set up an authenticator app" : "Add a way to confirm it's you"}
      >
        {(pending?.kind === "add" || pending?.kind === "authenticator") && (
          <TwoStepSetup
            start={pending.kind === "authenticator" ? "authenticator" : undefined}
            passkeyOnly={pending.kind === "add" && data.on}
            onDone={() => {
              close();
              toast.success("Saved. You'll use it next time you sign in.");
              refresh();
            }}
          />
        )}
      </Modal>

      <RenameDialog pending={pending?.kind === "rename" ? pending : null} onClose={close} onSaved={refresh} />

      <PasswordPrompt
        open={pending?.kind === "remove-passkey"}
        title="Remove this passkey?"
        description={
          pending?.kind === "remove-passkey" &&
          (strong <= 1
            ? `${pending.name} is your only way to confirm it's you. Add another passkey or an authenticator app first.`
            : `${pending.name} won't sign you in any more. Type your password to remove it.`)
        }
        confirmLabel="Remove passkey"
        destructive
        onClose={close}
        onConfirm={async (password) => {
          if (pending?.kind !== "remove-passkey") return;
          await authRequest(`/api/account/passkeys/${pending.id}`, "DELETE", { password });
          toast.success("Passkey removed.");
          refresh();
        }}
      />
      <PasswordPrompt
        open={pending?.kind === "remove-authenticator"}
        title="Remove your authenticator app?"
        description={
          strong <= 1
            ? "It's your only way to confirm it's you. Add a passkey first."
            : "Its codes won't sign you in any more. Type your password to remove it."
        }
        confirmLabel="Remove"
        destructive
        onClose={close}
        onConfirm={async (password) => {
          await authRequest("/api/account/authenticator", "DELETE", { password });
          toast.success("Authenticator app removed.");
          refresh();
        }}
      />
      <PasswordPrompt
        open={pending?.kind === "new-codes"}
        title="Make new backup codes?"
        description="Ten new codes, shown once. The ones you have now stop working."
        confirmLabel="Make new codes"
        onClose={close}
        onConfirm={async (password) => {
          const { backupCodes } = await authRequest<{ backupCodes: string[] }>("/api/account/backup-codes", "POST", {
            password,
          });
          setCodes(backupCodes);
        }}
      />
      <Modal open={!!codes} onClose={() => setCodes(null)} title="Backup codes">
        {codes && (
          <BackupCodes
            codes={codes}
            onDone={() => {
              setCodes(null);
              refresh();
            }}
          />
        )}
      </Modal>
    </div>
  );
}

/** Renaming a passkey: one question, then Save. */
function RenameDialog({
  pending,
  onClose,
  onSaved,
}: {
  pending: { id: string; name: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState<string | null>(null);
  if ((pending?.id ?? null) !== shown) {
    setShown(pending?.id ?? null);
    setName(pending?.name ?? "");
    setProblem(null);
  }
  if (!pending) return null;
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await authRequest(`/api/account/passkeys/${pending.id}`, "PATCH", { name });
      onClose();
      onSaved();
    } catch (error) {
      setProblem((error as AuthError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <QuestionSheet
      title="Rename the passkey"
      question="What should this passkey be called?"
      hint="So you know which device it is."
      onClose={onClose}
      busy={busy}
      problem={problem}
      save={{ label: "Save", onClick: () => void save(), loading: busy }}
    >
      <TextStep
        id="passkey-name"
        label="Passkey name"
        value={name}
        maxLength={60}
        onChange={setName}
        onDone={() => void save()}
      />
    </QuestionSheet>
  );
}
