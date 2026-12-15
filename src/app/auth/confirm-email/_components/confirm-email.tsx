"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import { AuthHeading, FormAlert } from "@/components/auth";
import { Button, LinkButton } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";

/** One tap confirms the email from its link; then on to wherever they were. */
export function ConfirmEmail({ token, next }: { token: string; next: string }) {
  const [state, setState] = React.useState<"ready" | "working" | "done">("ready");
  const [failure, setFailure] = React.useState<string | null>(null);
  const carryOn = next === "/auth/login" ? "Sign in" : "Carry on";

  if (state === "done")
    return (
      <>
        <CircleCheck className="mb-4 size-10 text-success-fg" aria-hidden />
        <AuthHeading title="Your email is confirmed" description="Thank you. Everything that needed it is open now." />
        <LinkButton href={next} fullWidth size="lg">
          {carryOn}
        </LinkButton>
      </>
    );

  return (
    <>
      <AuthHeading title="Confirm your email" description="One tap, and it's done." />
      <div className="space-y-5">
        {(failure || !token) && (
          <FormAlert title={failure ?? "This link isn't complete. Open it from the email again."}>
            <p>You can also type the 6-digit code from the email in Fowlex.</p>
          </FormAlert>
        )}
        <Button
          fullWidth
          size="lg"
          disabled={!token}
          loading={state === "working"}
          onClick={async () => {
            setState("working");
            setFailure(null);
            try {
              await authRequest("/api/auth/signup/link", "POST", { token });
              setState("done");
            } catch (e) {
              setFailure((e as AuthError).message);
              setState("ready");
            }
          }}
        >
          Confirm my email
        </Button>
        {failure && (
          <LinkButton href={next} variant="secondary" fullWidth>
            {carryOn}
          </LinkButton>
        )}
      </div>
    </>
  );
}
