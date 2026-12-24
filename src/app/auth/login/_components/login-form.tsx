"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormik } from "formik";
import { KeyRound } from "lucide-react";
import * as yup from "yup";

import { AuthHeading, Field, FormAlert, PasswordInput, useFocusFirstError, visibleError } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import {
  autofillWorks,
  cancelled,
  signInWithPasskey,
  stopPasskeyPrompt,
  usePasskeysWork,
} from "@/lib/auth/passkey-client";
import { safeRedirect } from "@/lib/auth/paths";

/** Where a sign-in goes next, as the server says it. */
type Signed = { choose?: boolean; signup?: boolean; next?: "two-step"; home?: string };
const PASSKEY_PATHS = { optionsPath: "/api/auth/passkey/options", verifyPath: "/api/auth/passkey" };

const FIELDS = ["email", "password"] as const;
type FieldName = (typeof FIELDS)[number];

const schema = yup.object({
  email: yup.string().trim().required("Enter your email.").email("Enter a valid email, like ada@fowlex.com."),
  password: yup.string().required("Enter your password."),
});

export function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const passkeys = usePasskeysWork();
  const [usingPasskey, setUsingPasskey] = React.useState(false);

  const next = safeRedirect(params.get("redirect"));
  const withRedirect = (path: string) => `${path}${next === "/" ? "" : `?redirect=${encodeURIComponent(next)}`}`;
  /** On from a sign-in: sign-up carried on, a business chosen, the second step, or in. */
  const goOn = React.useCallback(
    ({ choose, signup, next: step, home }: Signed) => {
      if (signup) router.replace("/auth/signup");
      // Two-step on: the second step first.
      else if (step === "two-step") router.replace(withRedirect("/auth/two-step"));
      // Someone in several businesses chooses which to open first.
      else if (choose) router.replace(withRedirect("/auth/choose"));
      // Where they were headed, else their own home page (Today, for owners and managers).
      // Server components render afresh for the new session.
      else router.replace(next === "/" && home ? home : next);
      router.refresh();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, next],
  );

  // Where the browser can, the email field offers the person's passkeys as they tap it.
  React.useEffect(() => {
    let live = true;
    void autofillWorks().then(async (works) => {
      if (!works || !live) return;
      try {
        goOn(await signInWithPasskey<Signed>(PASSKEY_PATHS, "sign-in", { autofill: true }));
      } catch (e) {
        if (live && !cancelled(e)) setFailure(e as AuthError);
      }
    });
    return () => {
      live = false;
      stopPasskeyPrompt();
    };
  }, [goOn]);

  const passkeySignIn = async () => {
    setFailure(null);
    setUsingPasskey(true);
    stopPasskeyPrompt();
    try {
      goOn(await signInWithPasskey<Signed>(PASSKEY_PATHS, "sign-in"));
    } catch (e) {
      if (!cancelled(e)) setFailure(e as AuthError);
    } finally {
      setUsingPasskey(false);
    }
  };

  const form = useFormik({
    initialValues: { email: params.get("email") ?? "", password: "" },
    validationSchema: schema,
    onSubmit: async (values) => {
      setFailure(null);
      try {
        stopPasskeyPrompt();
        goOn(
          await authRequest<Signed>("/api/auth/login", "POST", {
            email: values.email.trim(),
            password: values.password,
          }),
        );
      } catch (e) {
        setFailure(e as AuthError);
        // Keep what they typed, selected: one keystroke replaces it, and a near-miss can be fixed.
        passwordRef.current?.select();
      }
    },
  });
  useFocusFirstError(form, FIELDS);

  const error = (name: FieldName) => visibleError(form, name);
  const forgotHref = `/auth/forgot-password${form.values.email ? `?email=${encodeURIComponent(form.values.email.trim())}` : ""}`;

  return (
    <>
      <AuthHeading title="Sign in" description="Welcome back. Sign in to run the farm." />
      <form noValidate onSubmit={form.handleSubmit} className="space-y-5">
        {params.get("reason") === "expired" && !failure && (
          <FormAlert tone="info" title="Your session ended.">
            Sign in again to pick up where you left off.
          </FormAlert>
        )}
        {params.get("reason") === "signed_out" && !failure && <FormAlert tone="success" title="You've signed out." />}
        {params.get("reason") === "visit_ended" && !failure && (
          <FormAlert tone="success" title="The support visit has ended. Nothing else changed." />
        )}
        {params.get("reason") === "visit_expired" && !failure && (
          <FormAlert
            tone="info"
            title="That support link has expired or was used. Start a new visit from the console."
          />
        )}
        {failure && (
          <FormAlert title={failure.message}>
            {(failure.code === "invalid_credentials" || failure.code === "locked") && (
              <p>
                Forgot it? <Link href={forgotHref}>Reset your password</Link>
              </p>
            )}
          </FormAlert>
        )}

        <Field id="email" label="Email" error={error("email")}>
          {(a11y) => (
            <Input
              {...a11y}
              {...form.getFieldProps("email")}
              type="email"
              autoComplete="username webauthn"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus={!form.values.email}
              placeholder="ada@fowlex.com"
            />
          )}
        </Field>

        <Field
          id="password"
          label="Password"
          error={error("password")}
          action={
            <Link
              href={forgotHref}
              className="focus-ring rounded-sm text-xs text-fg-muted hover:text-fg hover:underline"
            >
              Forgot password?
            </Link>
          }
        >
          {(a11y) => (
            <PasswordInput
              {...a11y}
              {...form.getFieldProps("password")}
              ref={passwordRef}
              autoComplete="current-password"
              autoFocus={Boolean(form.values.email)}
            />
          )}
        </Field>

        <Button type="submit" fullWidth loading={form.isSubmitting}>
          {form.isSubmitting ? "Signing in…" : "Sign in"}
        </Button>
        {passkeys && (
          <>
            <div className="flex items-center gap-3 text-xs text-fg-subtle" aria-hidden>
              <span className="h-px flex-1 bg-line" />
              or
              <span className="h-px flex-1 bg-line" />
            </div>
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
          </>
        )}
      </form>
      <p className="mt-6 text-center text-sm text-fg-muted">
        New to Fowlex?{" "}
        <Link href="/auth/signup" className="focus-ring rounded-sm font-semibold text-brand-fg hover:underline">
          Set up your farm business
        </Link>
      </p>
    </>
  );
}
