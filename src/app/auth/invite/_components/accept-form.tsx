"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormik } from "formik";
import * as yup from "yup";

import { Field, FormAlert, PasswordInput, PasswordMeter, useFocusFirstError, visibleError } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";

const FIELDS = ["name", "password"] as const;

/**
 * How they join: `new` sets a name and a password (their account); `existing` already signs in to
 * Fowlex elsewhere, so gives that password; `signed-in` is signed in as that account already.
 */
export type AcceptMode = "new" | "existing" | "signed-in";

const newAccount = yup.object({
  name: yup
    .string()
    .trim()
    .required("Enter your name.")
    .min(2, "Enter your name.")
    .max(80, "Use at most 80 characters."),
  password: yup
    .string()
    .required("Choose a password.")
    .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
    .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`),
});
const existingAccount = yup.object({ password: yup.string().required("Enter your password.") });
const signedIn = yup.object({});

export function AcceptForm({ token, email, mode = "new" }: { token: string; email: string; mode?: AcceptMode }) {
  const router = useRouter();
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const form = useFormik({
    initialValues: { name: "", password: "" },
    validationSchema: mode === "new" ? newAccount : mode === "existing" ? existingAccount : signedIn,
    onSubmit: async (values) => {
      setFailure(null);
      try {
        const { home } = await authRequest<{ home: string }>("/api/auth/invite", "POST", {
          token,
          ...(mode === "new" && { name: values.name.trim() }),
          ...(mode !== "signed-in" && { password: values.password }),
        });
        router.replace(home);
        router.refresh();
      } catch (e) {
        setFailure(e as AuthError);
      }
    },
  });
  useFocusFirstError(form, FIELDS);

  return (
    <form noValidate onSubmit={form.handleSubmit} className="space-y-5">
      {failure && (
        <FormAlert title={failure.message}>
          {(failure.code === "invalid_credentials" || failure.code === "locked") && (
            <p>
              Forgot it?{" "}
              <Link href={`/auth/forgot-password?email=${encodeURIComponent(email)}`}>Reset your password</Link>
            </p>
          )}
        </FormAlert>
      )}
      {/* For password managers: the account this password belongs to. */}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      {mode === "new" && (
        <Field id="name" label="Your name" error={visibleError(form, "name")}>
          {(a11y) => <Input {...a11y} {...form.getFieldProps("name")} autoComplete="name" autoFocus />}
        </Field>
      )}
      {mode === "new" && (
        <Field id="password" label="Password" error={visibleError(form, "password")}>
          {(a11y) => (
            <div className="space-y-2.5">
              <PasswordInput {...a11y} {...form.getFieldProps("password")} autoComplete="new-password" />
              <PasswordMeter value={form.values.password} avoid={[form.values.name, email.split("@")[0]]} />
            </div>
          )}
        </Field>
      )}
      {mode === "existing" && (
        <Field id="password" label="Your Fowlex password" error={visibleError(form, "password")}>
          {(a11y) => (
            <PasswordInput {...a11y} {...form.getFieldProps("password")} autoComplete="current-password" autoFocus />
          )}
        </Field>
      )}
      <Button type="submit" fullWidth loading={form.isSubmitting}>
        {mode === "new" ? "Join and sign in" : "Join"}
      </Button>
    </form>
  );
}
