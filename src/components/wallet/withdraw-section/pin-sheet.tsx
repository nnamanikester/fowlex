"use client";

import * as React from "react";

import { CodeField, PasswordField, PinField } from "../proof-fields";
import { Field } from "@/components/auth";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";

import { type SheetProps } from "./withdraw-sheet";

/** Setting or resetting the person's six-digit withdrawal PIN. */
export function PinSheet({ reset, onClose, onDone }: SheetProps & { reset: boolean }) {
  const [pin, setPin] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  const mismatch = again.length === 6 && again !== pin;
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title={reset ? "Reset your withdrawal PIN" : "Set your withdrawal PIN"}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            changes={false}
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={pin.length !== 6 || again !== pin || !password || code.length !== 6}
            reason="Enter the PIN twice, your password and the code."
            onClick={() =>
              void action.run(() => apiRequest("/api/wallet/pin", "POST", { pin, password, code }), {
                success: "PIN saved.",
                onSuccess: onDone,
              })
            }
          >
            Save the PIN
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <PinField
          id="new-pin"
          label="New PIN"
          value={pin}
          onChange={setPin}
          action={action}
          hint="Six digits, not a pattern like 123456. Only you know it."
        />
        <Field id="pin-again" label="The PIN again" error={mismatch ? "The two PINs don't match." : undefined}>
          {(a11y) => (
            <Input
              {...a11y}
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={again}
              onChange={(e) => setAgain(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
            />
          )}
        </Field>
        <PasswordField value={password} onChange={setPassword} action={action} />
        <CodeField purpose="pin" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}
