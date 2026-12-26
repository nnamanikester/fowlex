"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Field, FormAlert, PasswordInput } from "@/components/auth";
import { CopyButton } from "@/components/kit/copy-button";
import { Panel } from "@/components/kit/panel";
import { PasswordPrompt } from "@/components/two-step/password-prompt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { type AuthError, authRequest } from "@/lib/auth/client";

/** At least this long, as the server asks (src/lib/admin/service.ts). */
const PASSWORD_MIN = 12;
const digitsOnly = (value: string) => value.replace(/[^\d ]/g, "").slice(0, 7);

/** A staff member's name, in the console's account page. */
export function NamePanel({ name: initial }: { name: string }) {
  const router = useRouter();
  const [name, setName] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Panel label="Your name" title="Your name" description="How you appear in the audit log and to colleagues.">
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setProblem(null);
          setBusy(true);
          try {
            await authRequest("/api/me/account", "PATCH", { name });
            toast.success("Name saved.");
            router.refresh();
          } catch (error) {
            setProblem((error as AuthError).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="flex-1">
          {problem && <FormAlert title={problem} />}
          <Field id="staff-name" label="Name">
            {(a11y) => <Input {...a11y} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
          </Field>
        </div>
        <Button type="submit" variant="secondary" loading={busy} disabled={!name.trim() || name.trim() === initial}>
          Save
        </Button>
      </form>
    </Panel>
  );
}

/** Changing the password: the current one first, 12 characters or more; other sessions end. */
export function PasswordPanel() {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  return (
    <Panel
      label="Password"
      title="Password"
      description="Forgot it? A super admin gives you a new one-time password from Staff."
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setFailure(null);
          setBusy(true);
          try {
            await authRequest("/api/me/password", "POST", { current, next });
            setCurrent("");
            setNext("");
            toast.success("Password changed. You're signed out everywhere else.");
          } catch (error) {
            setFailure(error as AuthError);
          } finally {
            setBusy(false);
          }
        }}
      >
        {failure && !failure.field && <FormAlert title={failure.message} />}
        <Field
          id="current-password"
          label="Current password"
          error={failure?.field === "current" ? failure.message : undefined}
        >
          {(a11y) => (
            <PasswordInput
              {...a11y}
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          )}
        </Field>
        <Field
          id="new-password"
          label="New password"
          hint={`At least ${PASSWORD_MIN} characters.`}
          error={failure?.field === "next" ? failure.message : undefined}
        >
          {(a11y) => (
            <PasswordInput
              {...a11y}
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" loading={busy} disabled={!current || next.length < PASSWORD_MIN}>
          Change password
        </Button>
      </form>
    </Panel>
  );
}

type Setup = { secret: string; qr: { size: number; path: string } };

/** The authenticator app beside passkeys (set up, or removed when a passkey is there), and recovery codes. */
export function AuthenticatorPanel({ on, recoveryCodesLeft }: { on: boolean; recoveryCodesLeft: number }) {
  const router = useRouter();
  const [setup, setSetup] = React.useState<Setup | null>(null);
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const [newCodes, setNewCodes] = React.useState(false);
  const [codes, setCodes] = React.useState<string[] | null>(null);

  const start = async () => {
    setProblem(null);
    try {
      setSetup(await authRequest<Setup>("/api/me/authenticator", "POST"));
    } catch (error) {
      setProblem((error as AuthError).message);
    }
  };

  return (
    <Panel
      label="Authenticator app"
      title="Authenticator app"
      description="A 6-digit code from an app, instead of a passkey."
      actions={
        on ? (
          <Button size="sm" variant="secondary" onClick={() => setRemoving(true)}>
            Remove
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => void start()}>
            Set up
          </Button>
        )
      }
    >
      {problem && <FormAlert title={problem} />}
      <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        {on ? <Badge tone="success">In use</Badge> : <Badge>Not set up</Badge>}
        {recoveryCodesLeft} recovery code{recoveryCodesLeft === 1 ? "" : "s"} left.
        <button
          type="button"
          className="focus-ring rounded-sm font-semibold text-brand-fg hover:underline"
          onClick={() => setNewCodes(true)}
        >
          Make new recovery codes
        </button>
      </p>

      <Modal open={!!setup} onClose={() => setSetup(null)} title="Set up an authenticator app">
        {setup && (
          <form
            noValidate
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await authRequest("/api/me/authenticator/confirm", "POST", { code });
                setSetup(null);
                setCode("");
                toast.success("Authenticator app set up.");
                router.refresh();
              } catch (error) {
                setProblem((error as AuthError).message);
                setCode("");
              } finally {
                setBusy(false);
              }
            }}
          >
            {problem && <FormAlert title={problem} />}
            <p className="text-sm text-fg-muted">Scan this with the app, then type the code it shows.</p>
            <svg
              role="img"
              aria-label="QR code for your authenticator app"
              viewBox={`0 0 ${setup.qr.size + 8} ${setup.qr.size + 8}`}
              shapeRendering="crispEdges"
              className="size-44 rounded-lg border border-line bg-white"
            >
              <path d={setup.qr.path} fill="#000" />
            </svg>
            <span className="flex items-center gap-1 rounded-lg bg-surface-subtle py-1 pl-3 pr-1">
              <code className="min-w-0 flex-1 break-all font-mono text-sm text-fg">
                {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
              </code>
              <CopyButton value={setup.secret} label="Copy the key" />
            </span>
            <Field id="staff-code" label="Code from the app">
              {(a11y) => (
                <Input
                  {...a11y}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="num text-lg tracking-[0.3em]"
                  value={code}
                  onChange={(e) => setCode(digitsOnly(e.target.value))}
                />
              )}
            </Field>
            <Button type="submit" loading={busy} disabled={!code.trim()}>
              Turn on
            </Button>
          </form>
        )}
      </Modal>

      <PasswordPrompt
        open={removing}
        title="Remove your authenticator app?"
        description="Its codes won't sign you in any more; your passkeys will. Type your password to remove it."
        confirmLabel="Remove"
        destructive
        onClose={() => setRemoving(false)}
        onConfirm={async (password) => {
          await authRequest("/api/me/authenticator", "DELETE", { password });
          toast.success("Authenticator app removed.");
          router.refresh();
        }}
      />
      <PasswordPrompt
        open={newCodes}
        title="Make new recovery codes?"
        description="Ten new codes, shown once. The ones you have now stop working."
        confirmLabel="Make new codes"
        onClose={() => setNewCodes(false)}
        onConfirm={async (password) => {
          const result = await authRequest<{ recoveryCodes: string[] }>("/api/me/recovery-codes", "POST", { password });
          setCodes(result.recoveryCodes);
        }}
      />
      <Modal open={!!codes} onClose={() => setCodes(null)} title="Your recovery codes">
        {codes && (
          <div className="space-y-4">
            <p className="text-sm text-fg-muted">Each signs you in once if you lose your phone. Shown only now.</p>
            <div className="relative rounded-xl border border-line bg-surface-subtle p-4">
              <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-sm text-fg">
                {codes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <CopyButton value={codes.join("\n")} label="Copy all codes" className="absolute right-2 top-2" />
            </div>
            <Button
              onClick={() => {
                setCodes(null);
                router.refresh();
              }}
            >
              I&apos;ve saved them
            </Button>
          </div>
        )}
      </Modal>
    </Panel>
  );
}
