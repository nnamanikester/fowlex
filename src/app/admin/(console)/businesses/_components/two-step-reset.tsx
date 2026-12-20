"use client";

import * as React from "react";

import { useConsole } from "../../../_components/console-context";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";

/**
 * For someone in a business who lost their phone and their backup codes, once support has checked
 * who they are: resets their two-step sign-in (support.reply), with a reason.
 */
export function TwoStepReset({
  businessId,
  person,
  onDone,
}: {
  businessId: string;
  person: { id: string; name: string };
  onDone: () => void;
}) {
  const { can, why } = useConsole();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={!can("support.reply")}
        reason={why("support.reply") ?? undefined}
        onClick={() => setOpen(true)}
      >
        Reset two-step
      </Button>
      <ConfirmSheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Reset ${person.name}'s two-step sign-in?`}
        subtitle="Only after checking who they are: they lost their phone and their backup codes."
        consequences={[
          "Their passkeys, authenticator app and backup codes stop working.",
          "They're signed out everywhere, in every business they work in.",
          "They sign in with their password and set up two-step again.",
        ]}
        confirmLabel="Reset two-step"
        destructive
        onConfirm={async (reason) => {
          await authRequest(`/api/businesses/${businessId}/people/${person.id}/two-step`, "DELETE", { reason });
          done(`${person.name}'s two-step sign-in was reset.`);
          setOpen(false);
          onDone();
        }}
      />
    </>
  );
}
