"use client";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonClasses } from "@/components/ui/button";
import { canReopen, reopenStuck } from "@/components/flow/reopen";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { Outgoing, Stuck } from "@/lib/offline/outbox";
import { refusalOf } from "@/lib/offline/refusals";
import { cn } from "@/lib/utils";
import { AttendanceConflict } from "./attendance-conflict";
import { LogConflict, savedOf } from "./log-conflict";
import { clashesOf } from "@/lib/people/attendance-offline";

/**
 * A save the server said no to, in plain words (docs/offline.md, "When the server says no"), with
 * what can be done: fix it in its flow, keep yours or what's saved after a change elsewhere, see
 * the plans. It's thrown away only by hand.
 */
export function StuckSave({
  stuck,
  owner,
  onRetry,
  onDismiss,
  waiting = [],
  onThrowAway = onDismiss,
}: {
  stuck: Stuck;
  /** An owner, who can change the plan. */
  owner: boolean;
  /** Send it again (with the version saved now, to keep yours over a change made elsewhere). */
  onRetry: (body: Record<string, unknown>, version?: number) => void;
  onDismiss: () => void;
  /** What waits on it, which goes with it when it's thrown away. */
  waiting?: Outgoing[];
  /** Throws it away with what waits on it. */
  onThrowAway?: () => void;
}) {
  const refusal = refusalOf(stuck, { owner });
  const [busy, setBusy] = React.useState(false);
  const [throwing, setThrowing] = React.useState(false);
  // A day logged on another phone too: both, to keep one or add them together.
  if (stuck.code === "already_logged" && savedOf(stuck)) return <LogConflict stuck={stuck} />;
  // A day's attendance marked on another phone too: each person both ways, to keep one.
  const clashes = clashesOf(stuck);
  if (clashes) return <AttendanceConflict stuck={stuck} clashes={clashes} />;
  const keepMine = async () => {
    setBusy(true);
    try {
      // What's saved now: its version is what yours goes over.
      const saved = await apiRequest<{ version?: number }>(stuck.url, "GET", undefined, { farm: stuck.farm ?? null });
      onRetry(stuck.body, saved.version);
    } catch (e) {
      toast.error(asProblem(e).message);
    } finally {
      setBusy(false);
    }
  };
  const actions = refusal.actions.filter((a) => a !== "fix" || canReopen(stuck));
  // Asked to check first: a question to answer, not an error.
  const question = actions.includes("send-anyway");
  return (
    <li
      data-tone={question ? "question" : "refused"}
      className={cn(
        "space-y-2 rounded-lg border px-2.5 py-2",
        question ? "border-warning-line bg-warning-subtle" : "border-transparent bg-danger-subtle",
      )}
    >
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-fg">{refusal.title}</span>
          <span className={question ? "block text-fg" : "block text-danger-fg"}>{refusal.detail}</span>
        </span>
        <button
          type="button"
          aria-label={`Throw away ${stuck.label}`}
          onClick={onDismiss}
          className="focus-ring grid size-7 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      {throwing && (
        <div className="space-y-2 rounded-md bg-surface px-2.5 py-2">
          <p className="text-fg">{throwAwayWords(stuck, waiting)}</p>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="danger" changes={false} onClick={onThrowAway}>
              Throw {waiting.length ? "them" : "it"} away
            </Button>
            <Button size="sm" variant="secondary" changes={false} onClick={() => setThrowing(false)}>
              Keep {waiting.length ? "them" : "it"}
            </Button>
          </div>
        </div>
      )}
      {actions.some((a) => a !== "discard") && (
        <div className="flex flex-wrap gap-1.5">
          {actions.includes("fix") && (
            <Button size="sm" changes={false} onClick={() => reopenStuck(stuck, onDismiss)}>
              Fix it
            </Button>
          )}
          {actions.includes("send-anyway") && !throwing && (
            <>
              <Button size="sm" changes={false} onClick={() => onRetry({ ...stuck.body, confirm: true })}>
                Send it anyway
              </Button>
              <Button size="sm" variant="secondary" changes={false} onClick={() => setThrowing(true)}>
                Throw it away
              </Button>
            </>
          )}
          {actions.includes("keep-mine") && (
            <Button size="sm" changes={false} loading={busy} onClick={() => void keepMine()}>
              Keep mine
            </Button>
          )}
          {actions.includes("keep-saved") && (
            <Button size="sm" variant="secondary" changes={false} onClick={onDismiss}>
              Keep what&apos;s saved
            </Button>
          )}
          {actions.includes("plans") && (
            <Link href="/settings/billing" className={buttonClasses({ variant: "secondary", size: "sm" })}>
              See the plans
            </Link>
          )}
        </div>
      )}
    </li>
  );
}

/** "This throws away Putting 300 chicks in House 1, and New batch, 27 Dec waiting on it. It can't be undone." */
export function throwAwayWords(stuck: Stuck, waiting: Outgoing[]) {
  const behind = waiting.map((w) => w.label);
  const list = behind.length > 1 ? `${behind.slice(0, -1).join(", ")} and ${behind.at(-1)}` : behind[0];
  return `This throws away ${stuck.label}${list ? `, and ${list} waiting on it` : ""}. It can't be undone.`;
}
