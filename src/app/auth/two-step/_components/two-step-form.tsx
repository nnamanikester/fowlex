"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { KeyRound } from "lucide-react";

import { AuthHeading, Field, FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { cancelled, signInWithPasskey } from "@/lib/auth/passkey-client";
import { safeRedirect } from "@/lib/auth/paths";

type Methods = { code: boolean; passkey: boolean; backup: boolean };
type Signed = { choose?: boolean; home?: string };

/** Six digits, as people type them: spaces allowed, nothing else. */
const digitsOnly = (value: string) => value.replace(/[^\d ]/g, "").slice(0, 7);

/**
 * The second step after a password: their passkey (offered first when they have one), a code from
 * their authenticator app, or a backup code for a lost phone. Losing all three goes through
 * Fowlex's support.
 */
export function TwoStepForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [methods, setMethods] = React.useState<Methods | null>(null);
  const [mode, setMode] = React.useState<"code" | "backup">("code");
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [usingPasskey, setUsingPasskey] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const next = safeRedirect(params.get("redirect"));

  React.useEffect(() => {
    let live = true;
    authRequest<{ methods: Methods }>("/api/auth/two-step", "GET")
      .then(({ methods: m }) => {
        if (!live) return;
        setMethods(m);
        if (!m.code) setMode("backup");
      })
      .catch((error) => live && setFailure(error as AuthError));
    return () => {
      live = false;
    };
  }, []);

  const goOn = ({ choose, home }: Signed) => {
    // Where they were headed, else their own home page (Today, for owners and managers).
    const to = next === "/" && home ? home : next;
    router.replace(choose ? `/auth/choose${next === "/" ? "" : `?redirect=${encodeURIComponent(next)}`}` : to);
    router.refresh();
  };
  const startAgain = failure?.code === "start_again" || failure?.code === "locked";

  const passkey = async () => {
    setFailure(null);
    setUsingPasskey(true);
    try {
      goOn(
        await signInWithPasskey<Signed>(
          { optionsPath: "/api/auth/passkey/options", verifyPath: "/api/auth/passkey" },
          "two-step",
        ),
      );
    } catch (error) {
      if (!cancelled(error)) setFailure(error as AuthError);
    } finally {
      setUsingPasskey(false);
    }
  };

  return (
    <>
      <AuthHeading
        title="Confirm it's you"
        description={
          methods?.passkey
            ? "Use your passkey, or a code, to finish signing in."
            : mode === "backup"
              ? "Type one of the backup codes you saved. Each works once."
              : "Open your authenticator app and type the 6-digit code for Fowlex."
        }
      />
      <div className="space-y-5">
        {failure && (
          <FormAlert title={failure.message}>
            {startAgain && (
              <p>
                <Link href="/auth/login">Back to sign in</Link>
              </p>
            )}
          </FormAlert>
        )}
        {methods?.passkey && (
          <Button type="button" fullWidth loading={usingPasskey} onClick={() => void passkey()}>
            <KeyRound className="size-4" aria-hidden />
            Use my passkey
          </Button>
        )}
        {methods && (methods.code || methods.backup) && (
          <form
            noValidate
            className="space-y-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setFailure(null);
              setBusy(true);
              try {
                goOn(
                  await authRequest<Signed>(
                    "/api/auth/two-step",
                    "POST",
                    mode === "backup" ? { backupCode: value } : { code: value },
                  ),
                );
              } catch (error) {
                setValue("");
                setFailure(error as AuthError);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field id="code" label={mode === "backup" ? "Backup code" : "Code from your app"}>
              {(a11y) =>
                mode === "backup" ? (
                  <Input
                    {...a11y}
                    key="backup"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="xxxxx-xxxxx"
                    className="font-mono"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                ) : (
                  <Input
                    {...a11y}
                    key="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus={!methods.passkey}
                    placeholder="123 456"
                    className="num text-lg tracking-[0.3em]"
                    value={value}
                    onChange={(e) => setValue(digitsOnly(e.target.value))}
                  />
                )
              }
            </Field>
            <Button
              type="submit"
              variant={methods.passkey ? "secondary" : "primary"}
              fullWidth
              loading={busy}
              disabled={!value.trim()}
            >
              Sign in
            </Button>
          </form>
        )}
        {methods && (
          <div className="space-y-2 text-center text-sm">
            {methods.code && (
              <button
                type="button"
                className="focus-ring rounded-md font-semibold text-brand-fg hover:underline"
                onClick={() => {
                  setMode(mode === "code" ? "backup" : "code");
                  setValue("");
                }}
              >
                {mode === "code" ? "Lost your phone? Use a backup code" : "Use my authenticator app instead"}
              </button>
            )}
            <p className="text-fg-muted">
              Lost your phone and your backup codes? Write to{" "}
              <a href="mailto:support@fowlex.com" className="font-semibold text-brand-fg hover:underline">
                support@fowlex.com
              </a>{" "}
              and we&apos;ll help you back in.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
