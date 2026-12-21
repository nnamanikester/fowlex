/** Account events as people say them (the audit log and notifications). */
export const EVENT_LABELS: Record<string, string> = {
  signed_in: "Signed in",
  sign_in_failed: "Wrong password",
  sign_in_locked: "Sign-in paused",
  signed_out: "Signed out",
  password_reset_requested: "Reset link sent",
  password_reset: "Password reset",
  joined: "Joined",
  signed_up: "Signed up",
  email_confirmed: "Email confirmed",
  withdrawal_pin_set: "Withdrawal PIN set",
  withdrawal_pin_locked: "Withdrawal PIN locked",
  support_visit_started: "Opened the business to help, as Fowlex support",
  support_visit_ended: "Finished helping, as Fowlex support",
  data_exported: "Exported everything",
  wallet_funded: "Added money to the wallet",
  authenticator_added: "Authenticator app set up",
  authenticator_removed: "Authenticator app removed",
  passkey_added: "Passkey added",
  passkey_removed: "Passkey removed",
  passkey_refused: "Passkey refused (it may have been copied)",
  backup_codes_made: "New backup codes made",
  two_step_reset: "Two-step sign-in reset by Fowlex support",
  device_signed_out: "Signed out a device",
  signed_out_everywhere: "Signed out every other device",
  password_changed: "Password changed",
  email_changed: "Email changed",
};

/** Events worth a second look: someone may be trying a password that isn't theirs. */
export const WARNING_EVENTS = ["sign_in_failed", "sign_in_locked", "withdrawal_pin_locked", "passkey_refused"];

export const eventLabel = (event: string | null | undefined) => (event && EVENT_LABELS[event]) || "Event";
