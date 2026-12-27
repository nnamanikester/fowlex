"use client";

import * as React from "react";
import { toast } from "sonner";

const ID = "connection";
/** What happens to what's recorded with no signal, and what waits for one. */
export const OFFLINE_WORDS =
  "What you record is kept on this phone and sends when the signal is back. Payments, codes and sign-in wait for a signal.";

/**
 * Says when the signal drops, and stays until it's back: what's added meanwhile is kept on the
 * phone and sent then (the outbox); only money, codes and bank accounts wait. Coming back online
 * says so and clears it.
 */
export function ConnectionNotice() {
  React.useEffect(() => {
    const offline = () =>
      toast.warning("You're offline", {
        id: ID,
        description: OFFLINE_WORDS,
        duration: Infinity,
      });
    const online = () => toast.success("Back online", { id: ID, description: undefined, duration: 3000 });
    if (!navigator.onLine) offline();
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, []);
  return null;
}
