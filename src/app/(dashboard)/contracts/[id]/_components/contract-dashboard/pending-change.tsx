"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/auth/client";
import type { ChangeView, ContractView } from "@/lib/contracts/service";
import { useAction } from "@/lib/use-action";

import { ChangeLines } from "./change-lines";

/** A change asked for and waiting: what would change, and (for owners) approve or turn it down. */
export function PendingChange({
  change,
  contract,
  canApprove,
  onDone,
}: {
  change: ChangeView;
  contract: ContractView;
  canApprove: boolean;
  onDone: () => void;
}) {
  const action = useAction();
  const [declining, setDeclining] = React.useState(false);
  const [note, setNote] = React.useState("");
  const decide = (approve: boolean) =>
    void action.run(() => apiRequest(`/api/contracts/changes/${change.id}`, "POST", { approve, note }), {
      key: approve ? "approve" : "decline",
      success: approve ? "Approved: the contract has its new terms." : "Turned down: they've been told why.",
      onSuccess: onDone,
    });
  return (
    <section
      aria-label="A change waiting for approval"
      className="space-y-4 rounded-xl border border-warning-line bg-warning-subtle p-5"
    >
      <div className="space-y-1">
        <p className="font-semibold text-fg-heading">
          {change.requestedBy} asked to change {Object.keys(change.after).length === 1 ? "a term" : "these terms"}
        </p>
        <p className="text-sm text-fg-muted">
          {canApprove
            ? "Nothing changes until you approve it."
            : "Waiting for an owner. Until they approve it, the contract keeps its terms."}
          {change.reason && ` Their reason: “${change.reason}”`}
        </p>
      </div>
      <ChangeLines change={change} contract={contract} />
      {canApprove && (
        <div className="space-y-3">
          <ActionFeedback action={action} />
          {declining ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Why you&apos;re turning it down</span>
                <Input
                  value={note}
                  autoFocus
                  maxLength={500}
                  placeholder="Why, so they know what to change"
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <Button
                changes
                variant="secondary"
                loading={action.isPending("decline")}
                disabled={!note.trim()}
                reason="Say why first."
                onClick={() => decide(false)}
              >
                Turn it down
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button loading={action.isPending("approve")} disabled={action.busy} onClick={() => decide(true)}>
                <CircleCheck /> Approve the change
              </Button>
              <Button changes variant="ghost" disabled={action.busy} onClick={() => setDeclining(true)}>
                Turn it down
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
