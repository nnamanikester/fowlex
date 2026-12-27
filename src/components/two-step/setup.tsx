"use client";

import * as React from "react";
import { KeyRound, Smartphone } from "lucide-react";

import { BackupCodes } from "./backup-codes";
import { Field, FormAlert } from "@/components/auth";
import { CopyButton } from "@/components/kit/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { cancelled, deviceHasPasskeys, deviceLabel, makePasskey } from "@/lib/auth/passkey-client";
import { WHY } from "@/lib/offline/online-only";

type Way = "passkey" | "authenticator";
type Setup = { secret: string; qr: { size: number; path: string } };

/** Six digits, as people type them: spaces allowed, nothing else. */
const digitsOnly = (value: string) => value.replace(/[^\d ]/g, "").slice(0, 7);

/**
 * Setting up a way to confirm it's you: a passkey first where this device can keep one (a
 * fingerprint, a face, the phone's PIN), an authenticator app otherwise, and either on request.
 * A first method brings backup codes, shown once; then `onDone`.
 */
export function TwoStepSetup({
  onDone,
  start,
  passkeyOnly = false,
}: {
  onDone: () => void;
  /** Which way to offer first; by default the passkey, where the device supports it. */
  start?: Way;
  /** Only add a passkey (from the Security page's "Add a passkey"). */
  passkeyOnly?: boolean;
}) {
  const [way, setWay] = React.useState<Way | null>(start ?? (passkeyOnly ? "passkey" : null));
  const [codes, setCodes] = React.useState<string[] | null>(null);

  React.useEffect(() => {
    if (way) return;
    let live = true;
    void deviceHasPasskeys().then((yes) => live && setWay(yes ? "passkey" : "authenticator"));
    return () => {
      live = false;
    };
  }, [way]);

  const finished = (backupCodes: string[] | null) => (backupCodes?.length ? setCodes(backupCodes) : onDone());

  if (codes) return <BackupCodes codes={codes} onDone={onDone} />;
  if (!way) return <p className="text-sm text-fg-muted">Checking what this device can do…</p>;
  return (
    <div className="space-y-4">
      {way === "passkey" ? <PasskeyStep onDone={finished} /> : <AuthenticatorStep onDone={finished} />}
      {!passkeyOnly && (
        <button
          type="button"
          className="focus-ring rounded-md text-sm font-semibold text-brand-fg hover:underline"
          onClick={() => setWay(way === "passkey" ? "authenticator" : "passkey")}
        >
          {way === "passkey" ? "Use an authenticator app instead" : "Use a passkey instead"}
        </button>
      )}
    </div>
  );
}

function PasskeyStep({ onDone }: { onDone: (codes: string[] | null) => void }) {
  const [name, setName] = React.useState(() => deviceLabel());
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setFailure(null);
        setBusy(true);
        try {
          const { backupCodes } = await makePasskey<{ backupCodes: string[] | null }>(
            { optionsPath: "/api/account/passkeys/options", savePath: "/api/account/passkeys" },
            { name: name.trim() || deviceLabel() },
          );
          onDone(backupCodes);
        } catch (error) {
          if (!cancelled(error)) setFailure(error as AuthError);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-subtle text-brand-fg" aria-hidden>
          <KeyRound className="size-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-fg-heading">Add a passkey</h3>
          <p className="mt-1 text-sm text-fg-muted">
            Sign in with your fingerprint, face or phone PIN instead of typing a code. It only works on Fowlex, so
            nobody can trick you into using it elsewhere.
          </p>
        </div>
      </div>
      {failure && <FormAlert title={failure.message} />}
      <Field id="passkey-name" label="Name it" hint="So you know which device it is later.">
        {(a11y) => <Input {...a11y} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Button type="submit" loading={busy} needsSignal={WHY.identity}>
        Add a passkey
      </Button>
    </form>
  );
}

function AuthenticatorStep({ onDone }: { onDone: (codes: string[] | null) => void }) {
  const [setup, setSetup] = React.useState<Setup | null>(null);
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<Setup>("/api/account/authenticator", "POST")
      .then((made) => live && setSetup(made))
      .catch((error) => live && setFailure(error as AuthError));
    return () => {
      live = false;
    };
  }, []);

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setFailure(null);
        setBusy(true);
        try {
          const { backupCodes } = await authRequest<{ backupCodes: string[] | null }>(
            "/api/account/authenticator/confirm",
            "POST",
            { code },
          );
          onDone(backupCodes);
        } catch (error) {
          setCode("");
          setFailure(error as AuthError);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-subtle text-brand-fg" aria-hidden>
          <Smartphone className="size-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-fg-heading">Set up an authenticator app</h3>
          <p className="mt-1 text-sm text-fg-muted">
            Google Authenticator, Microsoft Authenticator, 1Password or similar: it shows a new 6-digit code every 30
            seconds.
          </p>
        </div>
      </div>
      {failure && <FormAlert title={failure.message} />}
      {setup && (
        <>
          <ol className="list-decimal space-y-4 pl-5 text-[15px] leading-6 text-fg-muted marker:font-bold marker:text-fg">
            <li>
              Scan this with the app.
              <svg
                role="img"
                aria-label="QR code for your authenticator app"
                viewBox={`0 0 ${setup.qr.size + 8} ${setup.qr.size + 8}`}
                shapeRendering="crispEdges"
                className="mt-3 size-44 rounded-lg border border-line bg-white"
              >
                <path d={setup.qr.path} fill="#000" />
              </svg>
            </li>
            <li>
              Can&apos;t scan? Type this key instead:
              <span className="mt-2 flex items-center gap-1 rounded-lg bg-surface-subtle py-1 pl-3 pr-1">
                <code className="min-w-0 flex-1 break-all font-mono text-sm text-fg">
                  {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
                </code>
                <CopyButton value={setup.secret} label="Copy the key" />
              </span>
            </li>
            <li>Type the 6-digit code it shows.</li>
          </ol>
          <Field id="setup-code" label="Code from the app">
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123 456"
                className="num text-lg tracking-[0.3em]"
                value={code}
                onChange={(e) => setCode(digitsOnly(e.target.value))}
              />
            )}
          </Field>
          <Button type="submit" loading={busy} disabled={!code.trim()} needsSignal={WHY.identity}>
            Turn on
          </Button>
        </>
      )}
    </form>
  );
}
