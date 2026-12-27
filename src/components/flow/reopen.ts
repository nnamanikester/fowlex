"use client";

import type { Stuck } from "@/lib/offline/outbox";

/*
 * A save the server refused for a mistake in its answers opens its flow again, filled in, to fix and
 * send (docs/offline.md). The flow host says how it opens a flow; the header's list of what wasn't
 * saved asks it to.
 */
type Opener = (kind: string, answers: Record<string, unknown>, onDone: () => void) => boolean;
let opener: Opener | null = null;

/** The flow host's way to open a flow with answers; undone when the host goes. */
export function setReopener(next: Opener) {
  opener = next;
  return () => {
    if (opener === next) opener = null;
  };
}

/** Whether this refused save's flow can be opened again here. */
export const canReopen = (stuck: Stuck) => !!stuck.reopen && !!opener;

/** Opens its flow again with its answers; `onDone` once it's saved afresh. */
export function reopenStuck(stuck: Stuck, onDone: () => void) {
  return !!stuck.reopen && !!opener && opener(stuck.reopen.kind, stuck.reopen.answers, onDone);
}
