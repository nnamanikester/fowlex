"use client";

import * as React from "react";
import { MailCheck } from "lucide-react";

import { Field } from "@/components/auth";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { Action } from "@/lib/use-action";

/** What a code is for: the server's purposes (src/models/verification-code.ts). */
export type CodePurpose = "withdraw" | "approve" | "bank" | "pin" | "settings";

/**
 * The two-step code: "Email me a code", then the six digits from the email. The code goes to the
 * signed-in person's own address; asking again is allowed every 30 seconds.
 */
export function CodeField({
  purpose,
  value,
  onChange,
  action,
}: {
  purpose: CodePurpose;
  value: string;
  onChange: (code: string) => void;
  action: Action;
}) {
  const [sent, setSent] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const ask = async () => {
    setSending(true);
    setProblem(null);
    try {
      const r = await apiRequest<{ sentTo: string; minutes: number }>("/api/wallet/code", "POST", { purpose });
      setSent(`We emailed a code to ${r.sentTo}. It works for ${r.minutes} minutes.`);
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setSending(false);
    }
  };
  return (
    <Field
      id={`code-${purpose}`}
      label="Code from your email"
      error={action.fieldError("code") ?? problem ?? undefined}
      hint={sent ?? "We email you a six-digit code each time."}
      action={
        <Button size="sm" variant="ghost" loading={sending} onClick={() => void ask()}>
          <MailCheck /> {sent ? "Send again" : "Email me a code"}
        </Button>
      }
    >
      {(a11y) => (
        <Input
          {...a11y}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          placeholder="123456"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
        />
      )}
    </Field>
  );
}

/** The six-digit withdrawal PIN. */
export function PinField({
  id = "pin",
  label = "Withdrawal PIN",
  value,
  onChange,
  action,
  hint,
}: {
  id?: string;
  label?: string;
  value: string;
  onChange: (pin: string) => void;
  action: Action;
  hint?: string;
}) {
  return (
    <Field id={id} label={label} error={action.fieldError("pin")} hint={hint}>
      {(a11y) => (
        <Input
          {...a11y}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
        />
      )}
    </Field>
  );
}

/** The person's own password, asked again before a change to how money leaves. */
export function PasswordField({
  value,
  onChange,
  action,
}: {
  value: string;
  onChange: (v: string) => void;
  action: Action;
}) {
  return (
    <Field id="wallet-password" label="Your password" error={action.fieldError("password")}>
      {(a11y) => (
        <PasswordInput
          {...a11y}
          autoComplete="current-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}
