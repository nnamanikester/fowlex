"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { ReadOnlyModal } from "./read-only-modal";
import type { ReadOnlyOffer } from "@/lib/billing/offer";
import { readKey, writeKey } from "@/lib/install/client";
import { CanChangeProvider, READ_ONLY_EVENT, ShowPlansProvider } from "@/lib/read-only";

/**
 * Pages where a read-only business still changes things: paying (billing), and asking Fowlex for
 * help (src/lib/auth/guard.ts READ_ONLY_ALLOWED). The modal doesn't open on them either.
 */
export const PAGES_STILL_OPEN = ["/settings/billing", "/help"];

/** sessionStorage: the modal opened this visit. */
export const SHOWN_KEY = "fowlex_read_only_shown";

const noChange = () => () => undefined;
const isClient = () => true;
const isServer = () => false;

const stillOpen = (path: string) => PAGES_STILL_OPEN.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * The shell's side of a business that only reads (src/lib/billing/status.ts readOnlyReason):
 *
 * - once a visit (a browser session: when the app opens), the modal says what happened and shows
 *   the plans (the recommended one marked), each with one way to pay; it can be closed;
 * - after that it's views only: every control that changes something (useCanChange) looks
 *   disabled, and a tap reopens the modal with a calm word on why; so does any change the server
 *   refuses with 403 `read_only`.
 *
 * Reads, exports and downloads carry on. With no offer (the business is paid up) it's just the shell.
 */
export function ReadOnlyGate({
  offer,
  canPay,
  waiting = false,
  children,
}: {
  offer: ReadOnlyOffer | null;
  /** Owners pay; everyone else is asked to tell them. */
  canPay: boolean;
  /** Another ask is showing first (two-step sign-in setup, src/components/two-step/gate.tsx). */
  waiting?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "/";
  // The two-step setup asks first: while it shows (in place of the page) nothing opens here, and its
  // own buttons work. The plans come after it's done or put off.
  const open = !!offer && !stillOpen(pathname) && !waiting;
  const hydrated = React.useSyncExternalStore(noChange, isClient, isServer);
  const [shown, setShown] = React.useState({ decided: false, asked: false, visible: false });
  // Once a visit: the first page it can show on (never billing or help) opens it, unless this
  // browser session already saw it. Worked out while rendering, once the browser is known.
  if (hydrated && open && !shown.decided)
    setShown({ decided: true, asked: false, visible: readKey("sessionStorage", SHOWN_KEY) !== "1" });
  React.useEffect(() => {
    if (shown.visible) writeKey("sessionStorage", SHOWN_KEY, "1");
  }, [shown.visible]);

  const blocked = React.useCallback(() => setShown((s) => ({ ...s, asked: true, visible: true })), []);
  const showPlans = React.useCallback(() => setShown((s) => ({ ...s, asked: false, visible: true })), []);

  // A change the server refused (one no control knew about): the same as a blocked tap.
  React.useEffect(() => {
    if (!offer) return;
    window.addEventListener(READ_ONLY_EVENT, blocked);
    return () => window.removeEventListener(READ_ONLY_EVENT, blocked);
  }, [offer, blocked]);

  const value = React.useMemo(() => ({ canChange: !open, blocked }), [open, blocked]);
  if (!offer) return children;
  return (
    <ShowPlansProvider value={showPlans}>
      <CanChangeProvider value={value}>
        {children}
        <ReadOnlyModal
          offer={offer}
          canPay={canPay}
          open={shown.visible}
          asked={shown.asked}
          onClose={() => setShown((s) => ({ ...s, visible: false }))}
        />
      </CanChangeProvider>
    </ShowPlansProvider>
  );
}
