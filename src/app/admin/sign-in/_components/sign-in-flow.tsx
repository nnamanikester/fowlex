"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { AuthHeading, Field, FormAlert, PasswordInput } from "@/components/auth";
import { CopyButton } from "@/components/kit/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { safeRedirect } from "@/lib/auth/paths";

type Step = "password" | "code" | "enrol" | "codes";
type Enrolment = {
  secret: string;
  email: string;
  mustChangePassword: boolean;
  qr: { size: number; path: string };
};

/** At least this long, as the server asks (src/lib/admin/service.ts). */
const PASSWORD_MIN = 12;

/**
 * Signing in to the console, one step a screen: email and password, then always a code from an
 * authenticator app (or a recovery code). Someone without an authenticator sets one up first
 * (scan, confirm a code, and a new password after a one-time one), then sees their recovery codes
 * once.
 */
export function SignInFlow() {
  const params = useSearchParams();
  const router = useRouter();
  const [step, setStep] = React.useState<Step>("password");
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([]);

  const home = safeRedirect(params.get("redirect"));
  const enter = () => {
    // Next keeps a page's state for the way back: nothing of this sign-in (the recovery codes
    // least of all) is left in it.
    setStep("password");
    setRecoveryCodes([]);
    setFailure(null);
    router.replace(home);
    router.refresh();
  };
  /** A refusal: "start again" goes back to the password, anything else stays on this step. */
  const refused = (e: unknown) => {
    const problem = e as AuthError;
    setFailure(problem);
    if (problem.code === "start_again" || problem.code === "locked") setStep("password");
  };
  const moveTo = (next: Step) => {
    setFailure(null);
    setStep(next);
  };

  const alert = failure ? (
    <FormAlert title={failure.message} />
  ) : step === "password" && params.get("reason") === "expired" ? (
    <FormAlert tone="info" title="Your session ended.">
      Sessions end after 30 minutes without use, and 8 hours after signing in.
    </FormAlert>
  ) : null;

  if (step === "code")
    return <CodeStep alert={alert} onDone={enter} onFailure={refused} onStart={() => setFailure(null)} />;
  if (step === "enrol")
    return (
      <EnrolStep
        alert={alert}
        onFailure={refused}
        onStart={() => setFailure(null)}
        onDone={(codes) => {
          setRecoveryCodes(codes);
          moveTo("codes");
        }}
      />
    );
  if (step === "codes") return <RecoveryCodes codes={recoveryCodes} onDone={enter} />;
  return <PasswordStep alert={alert} onNext={moveTo} onFailure={refused} onStart={() => setFailure(null)} />;
}

type StepProps = { alert: React.ReactNode; onFailure: (e: unknown) => void; onStart: () => void };

function PasswordStep({ alert, onNext, onFailure, onStart }: StepProps & { onNext: (step: Step) => void }) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [remember, setRemember] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <AuthHeading
        title="Sign in to Fowlex Admin"
        description="For Fowlex staff. You'll need your authenticator app."
      />
      <form
        noValidate
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          onStart();
          setBusy(true);
          try {
            const { next } = await authRequest<{ next: "code" | "enrol" }>("/api/sign-in", "POST", {
              email: email.trim(),
              password,
              remember,
            });
            onNext(next);
          } catch (error) {
            onFailure(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        {alert}
        <Field id="email" label="Email">
          {(a11y) => (
            <Input
              {...a11y}
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field id="password" label="Password">
          {(a11y) => (
            <PasswordInput
              {...a11y}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-6 text-fg has-[:focus-visible]:[&>input]:ring-2 has-[:focus-visible]:[&>input]:ring-brand">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--brand))]"
          />
          <span>
            Keep me signed in for 30 days
            <span className="block text-sm text-fg-muted">Only on a device you alone use.</span>
          </span>
        </label>
        <Button type="submit" fullWidth loading={busy} disabled={!email.trim() || !password}>
          Continue
        </Button>
      </form>
    </>
  );
}

/** Six digits, as people type them: spaces allowed, nothing else. */
const digitsOnly = (value: string) => value.replace(/[^\d ]/g, "").slice(0, 7);

function CodeStep({ alert, onDone, onFailure, onStart }: StepProps & { onDone: () => void }) {
  const [recovery, setRecovery] = React.useState(false);
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <AuthHeading
        title={recovery ? "Use a recovery code" : "Enter your code"}
        description={
          recovery
            ? "One of the ten codes you saved when you set up your authenticator. Each works once."
            : "Open your authenticator app and type the 6-digit code for Fowlex Admin."
        }
      />
      <form
        noValidate
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          onStart();
          setBusy(true);
          try {
            await authRequest("/api/sign-in/code", "POST", recovery ? { recoveryCode: value } : { code: value });
            onDone();
          } catch (error) {
            setValue("");
            onFailure(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        {alert}
        <Field id="code" label={recovery ? "Recovery code" : "Code"}>
          {(a11y) =>
            recovery ? (
              <Input
                {...a11y}
                key="recovery"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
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
                autoFocus
                placeholder="123 456"
                className="num text-lg tracking-[0.3em]"
                value={value}
                onChange={(e) => setValue(digitsOnly(e.target.value))}
              />
            )
          }
        </Field>
        <Button type="submit" fullWidth loading={busy} disabled={!value.trim()}>
          Sign in
        </Button>
        <button
          type="button"
          className="focus-ring w-full rounded-md text-center text-sm font-semibold text-brand-fg hover:underline"
          onClick={() => {
            setRecovery(!recovery);
            setValue("");
          }}
        >
          {recovery ? "Use my authenticator app instead" : "Lost your phone? Use a recovery code"}
        </button>
      </form>
    </>
  );
}

function EnrolStep({ alert, onDone, onFailure, onStart }: StepProps & { onDone: (codes: string[]) => void }) {
  const [enrolment, setEnrolment] = React.useState<Enrolment | null>(null);
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  // A new secret each time this step opens; only the last one made counts.
  React.useEffect(() => {
    let live = true;
    authRequest<Enrolment>("/api/sign-in/enrol", "POST")
      .then((result) => live && setEnrolment(result))
      .catch((error) => live && onFailure(error));
    return () => {
      live = false;
    };
    // Once per visit to this step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shortPassword = !!enrolment?.mustChangePassword && password.length < PASSWORD_MIN;
  return (
    <>
      <AuthHeading
        title="Set up your authenticator"
        description="Every sign-in to the console needs a code from an authenticator app (Google Authenticator, 1Password, Authy or similar)."
      />
      {!enrolment ? (
        <div className="space-y-5">
          {alert}
          <p className="text-sm text-fg-muted">Making your code…</p>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            onStart();
            setBusy(true);
            try {
              const { recoveryCodes } = await authRequest<{ recoveryCodes: string[] }>(
                "/api/sign-in/enrol/confirm",
                "POST",
                enrolment.mustChangePassword ? { code, password } : { code },
              );
              onDone(recoveryCodes);
            } catch (error) {
              setCode("");
              onFailure(error);
            } finally {
              setBusy(false);
            }
          }}
        >
          {alert}
          <ol className="list-decimal space-y-4 pl-5 text-[15px] leading-6 text-fg-muted marker:font-bold marker:text-fg">
            <li>
              Scan this with your authenticator app.
              <svg
                role="img"
                aria-label="QR code for your authenticator app"
                viewBox={`0 0 ${enrolment.qr.size + 8} ${enrolment.qr.size + 8}`}
                shapeRendering="crispEdges"
                className="mt-3 size-48 rounded-lg border border-line bg-white"
              >
                <path d={enrolment.qr.path} fill="#000" />
              </svg>
            </li>
            <li>
              Can&apos;t scan? Type this key instead, for {enrolment.email}:
              <span className="mt-2 flex items-center gap-1 rounded-lg bg-surface-subtle py-1 pl-3 pr-1">
                <code className="min-w-0 flex-1 break-all font-mono text-sm text-fg">
                  {enrolment.secret.replace(/(.{4})/g, "$1 ").trim()}
                </code>
                <CopyButton value={enrolment.secret} label="Copy the key" />
              </span>
            </li>
            <li>Type the 6-digit code it shows.</li>
          </ol>
          {enrolment.mustChangePassword && (
            <Field
              id="new-password"
              label="Choose your own password"
              hint={`At least ${PASSWORD_MIN} characters. It replaces the one you were given.`}
            >
              {(a11y) => (
                <PasswordInput
                  {...a11y}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
          )}
          <Field id="code" label="Code from the app">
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
          <Button type="submit" fullWidth loading={busy} disabled={!code.trim() || shortPassword}>
            Turn on and sign in
          </Button>
        </form>
      )}
    </>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <>
      <AuthHeading
        title="Save your recovery codes"
        description="If you lose your phone, each of these signs you in once instead of a code. This is the only time they're shown: keep them in your password manager."
      />
      <div className="space-y-5">
        <div className="relative rounded-xl border border-line bg-surface-subtle p-4">
          <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-sm text-fg">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <CopyButton value={codes.join("\n")} label="Copy all codes" className="absolute right-2 top-2" />
        </div>
        <Button type="button" fullWidth onClick={onDone}>
          I&apos;ve saved them. Continue
        </Button>
      </div>
    </>
  );
}
