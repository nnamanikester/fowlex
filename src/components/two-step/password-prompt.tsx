"use client";

import * as React from "react";

import { Field, FormAlert, PasswordInput } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { AuthError } from "@/lib/auth/client";

/**
 * Asks for the person's password again before a change to how they sign in (removing a passkey or
 * the authenticator, new backup codes). `onConfirm` gets it; a refusal stays in the dialog.
 */
export function PasswordPrompt({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: (password: string) => Promise<unknown>;
}) {
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPassword("");
      setFailure(null);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setFailure(null);
          setBusy(true);
          try {
            await onConfirm(password);
            onClose();
          } catch (error) {
            setFailure(error as AuthError);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="text-sm text-fg-muted">{description}</div>
        {failure && <FormAlert title={failure.message} />}
        <Field id="confirm-password" label="Your password">
          {(a11y) => (
            <PasswordInput
              {...a11y}
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant={destructive ? "danger" : "primary"} loading={busy} disabled={!password}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
