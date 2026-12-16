"use client";

import * as React from "react";
import { Eye } from "lucide-react";

import { useConsole } from "../../../_components/console-context";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { authRequest } from "@/lib/auth/client";

export type Visit = {
  id: string;
  adminName: string;
  reason: string;
  write: boolean;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
};

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

/**
 * "Look as this business" (plan step 7.4): what it means, why (kept in the audit log and shown in
 * the business's activity), and, for staff with the second permission, whether to change things.
 * Opens the app as its owner sees it, in a new tab, for an hour at most.
 */
export function LookAsButton({
  base,
  businessName,
  ownerName,
  onStarted,
}: {
  base: string;
  businessName: string;
  ownerName: string | null;
  onStarted: () => void;
}) {
  const { can, why } = useConsole();
  const [open, setOpen] = React.useState(false);
  const [write, setWrite] = React.useState(false);
  const mayWrite = can("impersonate.write");
  if (!can("impersonate")) return null;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
        disabled={!ownerName}
        reason="It has no owner to look as."
      >
        <Eye /> Look as this business
      </Button>
      <ConfirmSheet
        open={open}
        onClose={() => {
          setOpen(false);
          setWrite(false);
        }}
        title={`Look as ${businessName}`}
        subtitle="To help, the way its owner sees it."
        confirmLabel={write ? "Open, able to change things" : "Open, read-only"}
        destructive={write}
        reasonLabel="Why are you looking?"
        reasonHint={`Kept in the audit log, and shown to ${businessName} in its activity.`}
        consequences={[
          <>
            The app opens in a new tab as {ownerName ?? "its owner"} sees it, with a banner saying it&apos;s you from
            Fowlex.
          </>,
          write ? (
            <>
              <strong>You can change things.</strong> Each change is logged as yours, as Fowlex.
            </>
          ) : (
            <>Read-only: nothing you do there can be saved.</>
          ),
          <>It ends in an hour, or when you end it from the banner.</>,
          <>The owner sees in their activity that Fowlex looked, and why.</>,
        ]}
        onConfirm={async (reason) => {
          const { link } = await authRequest<{ link: string }>(`${base}/visit`, "POST", { reason, write });
          window.open(link, "_blank", "noopener");
          done(write ? "Visit opened, able to change things" : "Visit opened, read-only");
          onStarted();
        }}
      >
        <label className="flex items-center justify-between gap-4 rounded-xl border border-line p-3 text-sm">
          <span>
            <span className="block font-semibold text-fg">Let me change things</span>
            <span className="block text-xs text-fg-muted">
              {mayWrite ? "Only when the owner asked you to fix something." : why("impersonate.write")}
            </span>
          </span>
          <ToggleSwitch checked={write} onChange={setWrite} disabled={!mayWrite} ariaLabel="Let me change things" />
        </label>
      </ConfirmSheet>
    </>
  );
}

/** The business's visits by Fowlex: who, why, read-only or not, and any still on, to end now. */
export function VisitsPanel({ base, visits, onChange }: { base: string; visits: Visit[]; onChange: () => void }) {
  const { can } = useConsole();
  const [busy, setBusy] = React.useState(false);
  // When the panel was drawn: a visit still on then is "on now" (the list reloads after a change).
  const [now] = React.useState(() => Date.now());
  const on = visits.filter((v) => !v.endedAt && Date.parse(v.endsAt) > now);
  return (
    <Panel
      label="Visits by Fowlex"
      title="Visits by Fowlex"
      description="Staff who looked as this business, and why."
      actions={
        on.length > 0 && can("impersonate") ? (
          <Button
            variant="secondary"
            size="sm"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await authRequest(`${base}/visit`, "DELETE");
                done(on.length === 1 ? "Visit ended" : "Visits ended");
                onChange();
              } finally {
                setBusy(false);
              }
            }}
          >
            End {on.length === 1 ? "the visit" : `${on.length} visits`} now
          </Button>
        ) : undefined
      }
      flush
    >
      {visits.length ? (
        <ul className="divide-y divide-line">
          {visits.map((v) => {
            const live = on.includes(v);
            return (
              <li key={v.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">
                    {v.adminName} · {time(v.startedAt)}
                  </span>
                  <span className="block text-fg-muted">{v.reason}</span>
                </span>
                <span className="flex shrink-0 flex-wrap justify-end gap-1">
                  <Badge tone={v.write ? "warning" : "neutral"}>{v.write ? "Could change" : "Read-only"}</Badge>
                  {live && <Badge tone="info">On now</Badge>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-5 py-6 text-sm text-fg-muted">Nobody from Fowlex has looked as this business.</p>
      )}
    </Panel>
  );
}
