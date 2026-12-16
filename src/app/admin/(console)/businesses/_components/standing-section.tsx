"use client";

import * as React from "react";
import { PauseCircle, PlayCircle, Trash2 } from "lucide-react";

import { useConsole } from "../../../_components/console-context";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";

type Sheet = "suspend" | "restore" | "delete" | null;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });

/**
 * Suspend, restore and delete (plan step 7.5), at the foot of a business's overview: each says what
 * it does before it does it, asks why, and deleting asks for the business's name typed and waits
 * thirty days. Hidden from roles that can do none of them.
 */
export function StandingSection({
  base,
  businessName,
  status,
  suspension,
  deletionOpen,
  onChange,
}: {
  base: string;
  businessName: string;
  status: string;
  suspension: { at: string; byName: string; reason: string } | null;
  /** Its data's deletion is scheduled already (shown on the Billing tab). */
  deletionOpen: boolean;
  onChange: () => void;
}) {
  const { can } = useConsole();
  const [sheet, setSheet] = React.useState<Sheet>(null);
  const canSuspend = can("business.suspend");
  const canDelete = can("data.delete");
  if (!canSuspend && !canDelete) return null;
  const suspended = status === "suspended";
  const close = () => setSheet(null);

  return (
    <Panel
      label="Suspend or delete"
      title="Suspend or delete"
      description="For fraud, abuse or a request to leave. Each is kept in the audit log with your reason."
    >
      <div className="space-y-4">
        {suspended && suspension && (
          <p className="rounded-lg bg-danger-subtle p-3 text-sm text-danger-fg">
            Suspended {day(suspension.at)} by {suspension.byName}: {suspension.reason}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {canSuspend &&
            (suspended ? (
              <Button variant="secondary" onClick={() => setSheet("restore")}>
                <PlayCircle /> Restore {businessName}
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => setSheet("suspend")}
                disabled={status !== "active"}
                reason="It's closed."
              >
                <PauseCircle /> Suspend {businessName}
              </Button>
            ))}
          {canDelete && (
            <Button
              variant="secondary"
              onClick={() => setSheet("delete")}
              disabled={deletionOpen}
              reason="Its deletion is scheduled already: see Billing."
            >
              <Trash2 /> Delete its data
            </Button>
          )}
        </div>
      </div>

      <ConfirmSheet
        open={sheet === "suspend"}
        onClose={close}
        destructive
        title={`Suspend ${businessName}`}
        subtitle="For fraud or abuse. It can be restored, exactly as it was."
        confirmLabel={`Suspend ${businessName}`}
        consequences={[
          "Everyone in it is signed out now, and nobody can sign in until it's restored.",
          "Its customers see it's unavailable on its pay links and order page, and can't pay or order through Fowlex.",
          "Scheduled jobs and billing leave it be: nothing is charged or sent.",
          "Nothing is deleted: every record stays as it is.",
        ]}
        onConfirm={async (reason) => {
          await authRequest(`${base}/suspension`, "POST", { action: "suspend", reason });
          done(`${businessName} suspended`);
          onChange();
        }}
      />
      <ConfirmSheet
        open={sheet === "restore"}
        onClose={close}
        title={`Restore ${businessName}`}
        subtitle="Open again, as it was."
        confirmLabel={`Restore ${businessName}`}
        consequences={[
          "Its people can sign in again, and find everything as they left it.",
          "Its pay links and order page work again; jobs and billing pick it up from tomorrow's run.",
        ]}
        onConfirm={async (reason) => {
          await authRequest(`${base}/suspension`, "POST", { action: "restore", reason });
          done(`${businessName} restored`);
          onChange();
        }}
      />
      <ConfirmSheet
        open={sheet === "delete"}
        onClose={close}
        destructive
        title={`Delete ${businessName}'s data`}
        subtitle="On request, or to close a case. It waits thirty days first."
        confirmLabel="Schedule the deletion"
        typeToConfirm={businessName}
        consequences={[
          "Its data is deleted in 30 days: farms, batches, logs, customers, invoices, people and settings.",
          "Until then it can be stopped or paused from the Billing tab; on the day, a second confirmation deletes it.",
          "Fowlex's own payments and invoices to it, and its wallet's ledger, are kept, as the law asks.",
        ]}
        onConfirm={async (reason) => {
          await authRequest(`${base}/deletion`, "POST", { action: "request", reason, confirmName: businessName });
          done("Deletion scheduled for 30 days from now");
          onChange();
        }}
      />
    </Panel>
  );
}
