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
  "signed_up",
  "email_confirmed",
  "withdrawal_pin_set",
  "withdrawal_pin_locked",
  "support_visit_started",
  "support_visit_ended",
  "data_exported",
  "wallet_funded",
  "authenticator_added",
  "authenticator_removed",
  "passkey_added",
  "passkey_removed",
  "passkey_refused",
  "backup_codes_made",
  "two_step_reset",
  "device_signed_out",
  "signed_out_everywhere",
  "password_changed",
  "email_changed",
] as const;
export type AuditEvent = (typeof EVENTS)[number];

/** A membership: the person in the business the event is logged in. */
type Person = { _id?: unknown; id?: unknown; businessId: unknown; name: string; email: string };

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
        businessId: person.businessId,
        farmId: null,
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
