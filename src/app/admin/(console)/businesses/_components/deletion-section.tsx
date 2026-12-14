"use client";

import * as React from "react";

import { ReasonDialog } from "./features-section";
import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { asProblem, authRequest } from "@/lib/auth/client";

export type DeletionData = {
  id: string;
  status: "scheduled" | "paused" | "due" | "stopped" | "done";
  readOnlySince: string;
  scheduledFor: string;
  note: string;
  doneAt: string | null;
  deleted: Record<string, number> | null;
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
const LABELS: Record<DeletionData["status"], { label: string; tone: "info" | "warning" | "danger" | "neutral" }> = {
  scheduled: { label: "Scheduled", tone: "info" },
  paused: { label: "Paused", tone: "neutral" },
  due: { label: "Waiting for confirmation", tone: "warning" },
  stopped: { label: "Stopped", tone: "neutral" },
  done: { label: "Deleted", tone: "danger" },
};

/**
 * A business's data deletion in the console (src/lib/billing/retention.ts): when it started
 * reading only, the day its data is to go, and what staff may do: stop it (data.delete), pause or
 * resume it (business.suspend), and, once its day has come, confirm it (data.delete), typing the
 * business's name. Each asks why, and is audited. Nothing is deleted without that confirmation.
 */
export function DeletionSection({
  path,
  businessName,
  deletion,
  canDelete,
  canSuspend,
  onChange,
}: {
  path: string;
  businessName: string;
  deletion: DeletionData;
  canDelete: boolean;
  canSuspend: boolean;
  onChange: () => Promise<void>;
}) {
  const [asking, setAsking] = React.useState<"stop" | "pause" | "resume" | "confirm" | null>(null);
  const open = deletion.status === "scheduled" || deletion.status === "paused" || deletion.status === "due";
  const send = async (body: Record<string, unknown>) => {
    await authRequest(`${path}/deletion`, "POST", body);
    await onChange();
  };
  const status = LABELS[deletion.status];
  return (
    <Panel label="Data deletion" title="Data deletion" flush>
      <div className="space-y-3 px-5 py-4 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          <span className="text-fg-muted">
            Read-only since {when(deletion.readOnlySince)}.{" "}
            {deletion.status === "done" && deletion.doneAt
              ? `Its data was deleted on ${when(deletion.doneAt)}.`
              : `${open ? "To be deleted" : "Was to be deleted"} from ${when(deletion.scheduledFor)}, once confirmed.`}
          </span>
        </p>
        {deletion.note && <p className="text-fg-muted">“{deletion.note}”</p>}
        {deletion.deleted && (
          <p className="text-fg-muted">
            Records deleted:{" "}
            {Object.entries(deletion.deleted)
              .map(([name, n]) => `${name} ${n}`)
              .join(", ")}
          </p>
        )}
        {open && (canDelete || canSuspend) && (
          <div className="flex flex-wrap gap-2">
            {canSuspend && deletion.status !== "paused" && (
              <Button size="sm" variant="secondary" onClick={() => setAsking("pause")}>
                Pause
              </Button>
            )}
            {canSuspend && deletion.status === "paused" && (
              <Button size="sm" variant="secondary" onClick={() => setAsking("resume")}>
                Resume
              </Button>
            )}
            {canDelete && (
              <Button size="sm" variant="secondary" onClick={() => setAsking("stop")}>
                Stop it
              </Button>
            )}
            {canDelete && deletion.status === "due" && (
              <Button size="sm" variant="danger" onClick={() => setAsking("confirm")}>
                Delete the data
              </Button>
            )}
          </div>
        )}
      </div>
      {asking && asking !== "confirm" && (
        <ReasonDialog
          title={asking === "stop" ? "Stop this deletion?" : asking === "pause" ? "Pause this deletion?" : "Resume it?"}
          description={
            asking === "stop"
              ? "Its data stays. It's scheduled again only if the business reads only anew."
              : asking === "pause"
                ? "It waits, even past its day, until it's resumed."
                : "It goes on; past its day, it waits for confirmation."
          }
          confirm={asking === "stop" ? "Stop it" : asking === "pause" ? "Pause" : "Resume"}
          onClose={() => setAsking(null)}
          onConfirm={(reason) => send({ action: asking, reason })}
        />
      )}
      {asking === "confirm" && (
        <ConfirmDeletion businessName={businessName} onClose={() => setAsking(null)} onConfirm={send} />
      )}
    </Panel>
  );
}

function ConfirmDeletion({
  businessName,
  onClose,
  onConfirm,
}: {
  businessName: string;
  onClose: () => void;
  onConfirm: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="Delete this business's data?">
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onConfirm({ action: "confirm", reason, confirmName: name });
            onClose();
          } catch (error) {
            setProblem(asProblem(error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {problem && <FormAlert title={problem} />}
        <p className="text-[15px] leading-6 text-fg-muted">
          Every record of {businessName} goes, for good. What it paid Fowlex, and Fowlex&apos;s invoices, are kept.
        </p>
        <Field id="confirm-name" label={`Type ${businessName} to confirm`}>
          {(a11y) => <Input {...a11y} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field id="confirm-reason" label="Why" hint="At least 10 characters. It's kept in the audit log.">
          {(a11y) => <Textarea {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy} disabled={name.trim() !== businessName}>
            Delete the data
          </Button>
        </div>
      </form>
    </Modal>
  );
}
