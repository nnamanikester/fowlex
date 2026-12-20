"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { PasswordPrompt } from "@/components/two-step/password-prompt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AuthError } from "@/lib/auth/client";
import { authRequest } from "@/lib/auth/client";
import { cancelled, deviceLabel, makePasskey, usePasskeysWork } from "@/lib/auth/passkey-client";

type Data = {
  authenticator: boolean;
  recoveryCodesLeft: number;
  passkeys: { id: string; name: string; createdAt: string; lastUsedAt: string | null; synced: boolean }[];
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

/**
 * A staff member's passkeys for the console, beside their authenticator app: add one on this
 * device, rename one, remove one (with their password). The last way to give a second step stays.
 */
export function StaffPasskeys({ data }: { data: Data }) {
  const router = useRouter();
  const works = usePasskeysWork();
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState<{ id: string; name: string } | null>(null);
  const only = !data.authenticator && data.passkeys.length <= 1;

  const add = async () => {
    setProblem(null);
    setBusy(true);
    try {
      await makePasskey(
        { optionsPath: "/api/me/passkeys/options", savePath: "/api/me/passkeys" },
        { name: deviceLabel() },
      );
      toast.success("Passkey added. Use it next time you sign in.");
      router.refresh();
    } catch (error) {
      if (!cancelled(error)) setProblem((error as AuthError).message);
    } finally {
      setBusy(false);
    }
  };

  const rename = async (id: string, current: string) => {
    const name = window.prompt("Name this passkey", current)?.trim();
    if (!name || name === current) return;
    try {
      await authRequest(`/api/me/passkeys/${id}`, "PATCH", { name });
      router.refresh();
    } catch (error) {
      setProblem((error as AuthError).message);
    }
  };

  return (
    <div className="space-y-6">
      {problem && <FormAlert title={problem} />}
      <Panel
        label="Passkeys"
        title="Passkeys"
        description="Sign in with your fingerprint, face or device PIN: both steps at once, no code to type."
        actions={
          works && (
            <Button size="sm" variant="secondary" loading={busy} onClick={() => void add()}>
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
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <button
                    type="button"
                    className="focus-ring block truncate rounded-sm text-left font-semibold text-fg hover:underline"
                    onClick={() => void rename(p.id, p.name)}
                    aria-label={`Rename ${p.name}`}
                  >
                    {p.name}
                  </button>
                  <span className="block text-xs text-fg-subtle">
                    Added {at(p.createdAt)} · {p.lastUsedAt ? `Last used ${at(p.lastUsedAt)}` : "Not used yet"}
                  </span>
                </span>
                <Button variant="ghost" size="icon" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p)}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-fg-muted">No passkeys yet.</p>
        )}
      </Panel>
      <Panel label="Authenticator app" title="Authenticator app">
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          {data.authenticator ? <Badge tone="success">In use</Badge> : <Badge>Not set up</Badge>}
          {data.recoveryCodesLeft} recovery code{data.recoveryCodesLeft === 1 ? "" : "s"} left. Lost everything? A super
          admin resets your sign-in from Staff.
        </p>
      </Panel>
      <PasswordPrompt
        open={!!removing}
        title="Remove this passkey?"
        description={
          only
            ? "It's your only way to confirm it's you. Add another passkey first."
            : `${removing?.name ?? ""} won't sign you in any more. Type your password to remove it.`
        }
        confirmLabel="Remove passkey"
        destructive
        onClose={() => setRemoving(null)}
        onConfirm={async (password) => {
          await authRequest(`/api/me/passkeys/${removing!.id}`, "DELETE", { password });
          toast.success("Passkey removed.");
          router.refresh();
        }}
      />
    </div>
  );
}
