"use client";

import * as React from "react";
import { Field } from "@/components/auth";
import { CodeInput } from "@/components/onboarding/code-input";

import { Saved } from "./saved";
import { type Setup } from "./use-setup";

/** Setup's "pin" screen: what it asks. */
export function PinStep({ s }: { s: Setup }) {
  const { view, pin, setPin, again, setAgain, setErrors, err } = s;
  return (
    <>
      {view.payments.pinSet ? (
        <Saved title="Your PIN" text="Set. Change it from the wallet any time." />
      ) : (
        <div className="space-y-5">
          <Field id="pin" label="PIN" error={err("pin")}>
            {(a11y) => (
              <CodeInput
                id={a11y.id}
                label="Your new PIN"
                secret
                value={pin}
                onChange={(v) => {
                  setPin(v);
                  setErrors({});
                }}
                invalid={!!err("pin")}
                describedBy={a11y["aria-describedby"]}
              />
            )}
          </Field>
          <Field id="again" label="Type it again" error={err("again")}>
            {(a11y) => (
              <CodeInput
                id={a11y.id}
                label="Your new PIN again"
                secret
                value={again}
                onChange={(v) => {
                  setAgain(v);
                  setErrors({});
                }}
                invalid={!!err("again")}
                describedBy={a11y["aria-describedby"]}
              />
            )}
          </Field>
        </div>
      )}
    </>
  );
}
