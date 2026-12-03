import "server-only";

import { randomUUID } from "node:crypto";

import { currentOp } from "./context";
import { AuditLogModel } from "@/models/audit-log";

/**
 * Things that happen to an account without changing a record people keep (signing in leaves only
 * bookkeeping behind): logged as events, so the audit log holds every action, not just edits.
 */
export const EVENTS = [
  "signed_in",
  "sign_in_failed",
  "sign_in_locked",
  "signed_out",
  "password_reset_requested",
  "password_reset",
  "joined",
] as const;
export type AuditEvent = (typeof EVENTS)[number];

type Person = { _id?: unknown; id?: unknown; farmId: unknown; name: string; email: string };

/**
 * Logs `event` for a person's account, as theirs: they signed in, or someone tried their password.
 * Never throws: an event that can't be logged must not stop the sign-in it describes.
 */
export async function logEvent(event: AuditEvent, person: Person, { by }: { by?: "them" | "nobody" } = {}) {
  const id = String(person._id ?? person.id);
  // A wrong password isn't the account's owner acting: nobody is known to have done it.
  const theirs = (by ?? (event === "sign_in_failed" || event === "sign_in_locked" ? "nobody" : "them")) === "them";
  try {
    // Plain rows, like the audit plugin's own.
    await AuditLogModel.insertMany([
      {
        farmId: person.farmId,
        actorId: theirs ? id : null,
        actorName: theirs ? person.name : "Someone",
        origin: theirs ? "person" : "system",
        opId: currentOp() ?? randomUUID(),
        action: "event",
        event,
        model: "User",
        docId: id,
        label: `${person.name} (${person.email})`,
        refs: { userId: id },
        changes: [],
      },
    ] as never[]);
  } catch (error) {
    console.error("[audit] logging an event", event, error);
  }
}
