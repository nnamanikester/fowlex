"use client";

import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { authRequest } from "@/lib/auth/client";

export function OpeningSheet({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title="Open the wallets"
      consequences={[
        "Reads Paystack's balance now and sets the platform wallet to it.",
        "Opens the wallet of the farm whose Paystack book that money was, so Fowlex's own starts at nothing.",
        "Once only: it can't be run again.",
      ]}
      confirmLabel="Open the wallets"
      onConfirm={async (reason) => {
        await authRequest("/api/treasury/open", "POST", { reason });
        await onDone();
      }}
    />
  );
}
