"use client";

import * as React from "react";

/**
 * Views only: a business that didn't pay (src/lib/billing/status.ts readOnlyReason) sees everything
 * and changes nothing. The kit's controls that change something (Button, Fab, MenuItem,
 * ToggleSwitch, ConfirmSheet) read useCanChange(): while it's false they look disabled, and a tap
 * says why, calmly, and opens the plans again (the shell's ReadOnlyGate). Anything else that tries
 * a change is answered 403 `read_only` by the server, and the client opens the plans then too
 * (READ_ONLY_EVENT, from authRequest).
 *
 * With no gate around it (the console, the portal, a test) everything can change.
 */
type CanChange = {
  /** Whether controls that change something work here. */
  canChange: boolean;
  /** A blocked control was tapped: say why and show the plans. */
  blocked: () => void;
};

const Ctx = React.createContext<CanChange>({ canChange: true, blocked: () => undefined });

/** The one question every control that changes something asks. */
export function useCanChange() {
  return React.useContext(Ctx);
}

/** What a blocked control says, on hover and when it's tapped. */
export const READ_ONLY_HINT = "Read-only until the subscription is paid.";

export { announceReadOnly, READ_ONLY_EVENT } from "./read-only-event";

/** Sets whether what's inside can change (the gate, around the shell; the modal, around its plans). */
export function CanChangeProvider({ value, children }: { value: CanChange; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const ShowPlans = React.createContext<(() => void) | null>(null);

/** Opens the read-only modal with the plans (the banner's "See plans"); null outside the gate. */
export function useShowPlans() {
  return React.useContext(ShowPlans);
}

export const ShowPlansProvider = ShowPlans.Provider;
