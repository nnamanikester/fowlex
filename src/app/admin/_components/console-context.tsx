"use client";

import * as React from "react";

import { type AdminAction, type AdminRole, canAdmin, lockedReason } from "@/lib/admin/permissions";

type Console = { role: AdminRole; can: (action: AdminAction) => boolean; why: (action: AdminAction) => string | null };

const ConsoleContext = React.createContext<Console>({
  role: "read_only",
  can: (a) => canAdmin("read_only", a),
  why: (a) => lockedReason("read_only", a),
});

/** The signed-in staff member's role, for every console screen under the shell. */
export function ConsoleProvider({ role, children }: { role: AdminRole; children: React.ReactNode }) {
  const value = React.useMemo<Console>(
    () => ({ role, can: (a) => canAdmin(role, a), why: (a) => lockedReason(role, a) }),
    [role],
  );
  return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

/**
 * What this person may do in the console. Screens hide what a role can never use (a whole page,
 * a tab), and for an action shown beside ones they can take, lock it and say who can:
 * `<Button disabled={!can("refund.issue")} reason={why("refund.issue") ?? undefined}>`.
 * The server checks every change again; this only keeps the screen honest.
 */
export const useConsole = () => React.useContext(ConsoleContext);
