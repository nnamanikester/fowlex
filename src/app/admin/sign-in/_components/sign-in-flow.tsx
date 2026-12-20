"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { KeyRound } from "lucide-react";

import { AuthHeading, Field, FormAlert, PasswordInput } from "@/components/auth";
import { CopyButton } from "@/components/kit/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import {
  autofillWorks,
  cancelled,
  deviceHasPasskeys,
  deviceLabel,
  makePasskey,
  signInWithPasskey,
  stopPasskeyPrompt,
  usePasskeysWork,
} from "@/lib/auth/passkey-client";
import { safeRedirect } from "@/lib/auth/paths";

/** What the person can give after their password. */
type Methods = { code: boolean; passkey: boolean };
const PASSKEY = { optionsPath: "/api/sign-in/passkey/options", verifyPath: "/api/sign-in/passkey" };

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
 * Signing in to the console, one step a screen: email and password, then a passkey or a code from
 * an authenticator app (or a recovery code). A passkey alone signs in too, from the first screen.
 * Someone with neither sets one up first (a passkey where the device can keep one, else an app;
 * and a new password after a one-time one), then sees their recovery codes once.
 */
export function SignInFlow() {
  const params = useSearchParams();
  const router = useRouter();
  const [step, setStep] = React.useState<Step>("password");
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([]);
  const [methods, setMethods] = React.useState<Methods>({ code: true, passkey: false });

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
    return (
      <CodeStep alert={alert} methods={methods} onDone={enter} onFailure={refused} onStart={() => setFailure(null)} />
    );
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
  return (
    <PasswordStep
      alert={alert}
      onNext={(next, m) => {
        if (m) setMethods(m);
        moveTo(next);
      }}
      onSignedIn={enter}
      onFailure={refused}
      onStart={() => setFailure(null)}
    />
  );
}

type StepProps = { alert: React.ReactNode; onFailure: (e: unknown) => void; onStart: () => void };

function PasswordStep({
  alert,
  onNext,
  onSignedIn,
  onFailure,
  onStart,
}: StepProps & { onNext: (step: Step, methods?: Methods) => void; onSignedIn: () => void }) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [remember, setRemember] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [usingPasskey, setUsingPasskey] = React.useState(false);
  const passkeys = usePasskeysWork();
  const rememberRef = React.useRef(remember);
  React.useEffect(() => {
    rememberRef.current = remember;
  }, [remember]);

  // Where the browser can, the email field offers the person's passkeys as they tap it.
  React.useEffect(() => {
    let live = true;
    void autofillWorks().then(async (works) => {
      if (!works || !live) return;
      try {
        await signInWithPasskey(PASSKEY, "sign-in", { autofill: true, extra: { remember: rememberRef.current } });
        onSignedIn();
      } catch (error) {
        if (live && !cancelled(error)) onFailure(error);
      }
    });
    return () => {
      live = false;
      stopPasskeyPrompt();
    };
    // Once per visit to this step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const passkeySignIn = async () => {
    onStart();
    stopPasskeyPrompt();
    setUsingPasskey(true);
    try {
      await signInWithPasskey(PASSKEY, "sign-in", { extra: { remember } });
      onSignedIn();
    } catch (error) {
      if (!cancelled(error)) onFailure(error);
    } finally {
      setUsingPasskey(false);
    }
  };
  return (
    <>
      <AuthHeading
        title="Sign in to Fowlex Admin"
        description="For Fowlex staff. You'll need your passkey or authenticator app."
      />
      <form
        noValidate
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          onStart();
          setBusy(true);
          try {
            stopPasskeyPrompt();
            const { next, methods } = await authRequest<{ next: "code" | "enrol"; methods?: Methods }>(
              "/api/sign-in",
              "POST",
              { email: email.trim(), password, remember },
            );
            onNext(next, methods);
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
              autoComplete="username webauthn"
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
        {passkeys && (
          <Button
            type="button"
            variant="secondary"
            fullWidth
            loading={usingPasskey}
            onClick={() => void passkeySignIn()}
          >
            <KeyRound className="size-4" aria-hidden />
            Sign in with a passkey
          </Button>
        )}
      </form>
    </>
  );
}

/** Six digits, as people type them: spaces allowed, nothing else. */
const digitsOnly = (value: string) => value.replace(/[^\d ]/g, "").slice(0, 7);

function CodeStep({
  alert,
  methods,
  onDone,
  onFailure,
  onStart,
}: StepProps & { methods: Methods; onDone: () => void }) {
  // Someone with only a passkey types a recovery code if they type anything.
  const [recovery, setRecovery] = React.useState(!methods.code);
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [usingPasskey, setUsingPasskey] = React.useState(false);
  const passkey = async () => {
    onStart();
    setUsingPasskey(true);
    try {
      await signInWithPasskey(PASSKEY, "two-step");
      onDone();
    } catch (error) {
      if (!cancelled(error)) onFailure(error);
    } finally {
      setUsingPasskey(false);
    }
  };
  return (
    <>
      <AuthHeading
        title={methods.passkey ? "Confirm it's you" : recovery ? "Use a recovery code" : "Enter your code"}
        description={
          methods.passkey
            ? "Use your passkey, or a code, to finish signing in."
            : recovery
              ? "One of the ten codes you saved when you set up your authenticator. Each works once."
              : "Open your authenticator app and type the 6-digit code for Fowlex Admin."
        }
      />
      {methods.passkey && (
        <Button type="button" fullWidth loading={usingPasskey} className="mb-5" onClick={() => void passkey()}>
          <KeyRound className="size-4" aria-hidden />
          Use my passkey
        </Button>
      )}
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
        <Button
          type="submit"
          variant={methods.passkey ? "secondary" : "primary"}
          fullWidth
          loading={busy}
          disabled={!value.trim()}
        >
          Sign in
        </Button>
        {methods.code && (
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
        )}
      </form>
    </>
  );
}

function EnrolStep({ alert, onDone, onFailure, onStart }: StepProps & { onDone: (codes: string[]) => void }) {
  const [enrolment, setEnrolment] = React.useState<Enrolment | null>(null);
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // A passkey first where this device can keep one; the app otherwise, or on request.
  const [way, setWay] = React.useState<"passkey" | "app" | null>(null);
  React.useEffect(() => {
    let live = true;
    void deviceHasPasskeys().then((yes) => live && setWay(yes ? "passkey" : "app"));
    return () => {
      live = false;
    };
  }, []);
  const switchWay = (
    <button
      type="button"
      className="focus-ring w-full rounded-md text-center text-sm font-semibold text-brand-fg hover:underline"
      onClick={() => setWay(way === "passkey" ? "app" : "passkey")}
    >
      {way === "passkey" ? "Use an authenticator app instead" : "Use a passkey instead"}
    </button>
  );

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
  const newPassword = enrolment?.mustChangePassword && (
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
  );
  if (enrolment && way === "passkey")
    return (
      <>
        <AuthHeading
          title="Add a passkey"
          description="Sign in to the console with your fingerprint, face or device PIN. It only works on Fowlex Admin, so nobody can trick you into using it elsewhere."
        />
        <form
          noValidate
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            onStart();
            setBusy(true);
            try {
              const { recoveryCodes } = await makePasskey<{ recoveryCodes: string[] }>(
                { optionsPath: PASSKEY.optionsPath, savePath: PASSKEY.verifyPath },
                { purpose: "enrol", name: deviceLabel(), ...(enrolment.mustChangePassword && { password }) },
              );
              onDone(recoveryCodes);
            } catch (error) {
              if (!cancelled(error)) onFailure(error);
            } finally {
              setBusy(false);
            }
          }}
        >
          {alert}
          {newPassword}
          <Button type="submit" fullWidth loading={busy} disabled={shortPassword}>
            <KeyRound className="size-4" aria-hidden />
            Add a passkey and sign in
          </Button>
          {switchWay}
        </form>
      </>
    );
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
          {newPassword}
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
          {way && switchWay}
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
