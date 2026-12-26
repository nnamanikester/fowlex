"use client";

import { Check } from "lucide-react";

import { Field, PasswordInput } from "@/components/auth";
import { bigInput } from "@/components/onboarding/flow";
import { PASSWORD_MIN } from "@/lib/auth/password";
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import { cn } from "@/lib/utils";

import { without } from "./helpers";
import type { Signup } from "./use-signup";

/** The password, its rule ticked as it's met, and agreeing to the terms. */
export function PasswordFields({ s }: { s: Signup }) {
  const { password, setPassword, terms, setTerms, setErrors, field, err, typed } = s;
  return (
    <div className="space-y-5">
      <Field id="password" label="Password" error={err("password")}>
        {(a11y) => (
          <PasswordInput
            {...a11y}
            ref={field}
            value={password}
            onChange={typed("password", setPassword)}
            autoComplete="new-password"
            enterKeyHint="done"
            className={bigInput}
          />
        )}
      </Field>
      <p
        className={cn(
          "flex items-center gap-2 text-[15px] transition-colors",
          password.length >= PASSWORD_MIN ? "text-success-fg" : "text-fg-muted",
        )}
      >
        <span
          className={cn(
            "grid size-5 place-items-center rounded-full border-2 transition-colors",
            password.length >= PASSWORD_MIN ? "border-success bg-success text-white" : "border-line-strong",
          )}
          aria-hidden
        >
          {password.length >= PASSWORD_MIN && <Check className="size-3" strokeWidth={3.5} />}
        </span>
        At least {PASSWORD_MIN} characters. A short phrase is easy to remember.
      </p>
      <div className="space-y-1.5">
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-4 text-[15px] leading-6 text-fg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand">
          <input
            type="checkbox"
            checked={terms}
            onChange={(e) => {
              setTerms(e.target.checked);
              setErrors((now) => without(now, "terms"));
            }}
            aria-invalid={err("terms") ? true : undefined}
            aria-describedby={err("terms") ? "terms-error" : undefined}
            className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--brand))]"
          />
          <span>
            I agree to Fowlex&apos;s{" "}
            <a href={TERMS_URL} target="_blank" rel="noreferrer" className="font-semibold text-brand-fg underline">
              terms of service
            </a>{" "}
            and{" "}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="font-semibold text-brand-fg underline">
              privacy policy
            </a>
            .
          </span>
        </label>
        {err("terms") && (
          <p id="terms-error" role="alert" className="text-[13px] font-medium text-danger-fg">
            {err("terms")}
          </p>
        )}
      </div>
    </div>
  );
}
