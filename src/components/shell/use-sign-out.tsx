"use client";

import * as React from "react";
import { CloudOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { forgetOfflinePages } from "@/components/offline-ready";
import { authRequest } from "@/lib/auth/client";
import { waitingToSend } from "@/lib/offline/outbox";

/** Signs out of this browser and lands on the sign-in page, saying so while it happens. */
function useSignOutNow() {
  const router = useRouter();
  return async () => {
    const id = toast.loading("Signing out…");
    await authRequest("/api/auth/session", "DELETE").catch(() => undefined);
    await forgetOfflinePages();
    router.replace("/auth/login?reason=signed_out");
    router.refresh();
    toast.dismiss(id);
  };
}

// Whether the shell is asking "Sign out anyway?": one question, wherever Sign out was tapped.
let asking = 0;
const askers = new Set<() => void>();
const setAsking = (n: number) => {
  asking = n;
  for (const l of askers) l();
};

/**
 * Signs out, as now, when nothing is waiting on this phone. With saves of theirs not sent yet,
 * the shell's SignOutCheck asks first: they're kept for this person, and send next time they sign
 * in here (nobody else's session ever sends them).
 */
export function useSignOut() {
  const signOutNow = useSignOutNow();
  return async () => {
    const waiting = waitingToSend();
    if (waiting && askers.size) return setAsking(waiting);
    await signOutNow();
  };
}

/**
 * In the shell: "2 saves on this phone haven't been sent yet. Sign out anyway?" Signing out works
 * in a business that only reads too, so neither button counts as a change.
 */
export function SignOutCheck() {
  const waiting = React.useSyncExternalStore(
    (l) => {
      askers.add(l);
      return () => askers.delete(l);
    },
    () => asking,
    () => 0,
  );
  const signOutNow = useSignOutNow();
  const [busy, setBusy] = React.useState(false);
  const close = () => !busy && setAsking(0);
  return (
    <Modal open={waiting > 0} onClose={close} title="Sign out anyway?" compact>
      <div className="space-y-5">
        <div className="flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-full bg-warning-subtle text-warning-fg" aria-hidden>
            <CloudOff className="size-5" />
          </span>
          <h2 className="mt-3 text-balance text-lg font-extrabold tracking-tight text-fg-heading">Sign out anyway?</h2>
          <p className="mt-1.5 max-w-[34ch] text-sm leading-6 text-fg-muted">
            {waiting === 1 ? "1 save on this phone hasn't" : `${waiting} saves on this phone haven't`} been sent yet.{" "}
            {waiting === 1 ? "It'll send" : "They'll send"} next time you sign in.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={close} disabled={busy} changes={false}>
            Stay signed in
          </Button>
          <Button
            variant="danger"
            changes={false}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await signOutNow();
              } finally {
                setBusy(false);
                setAsking(0);
              }
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    </Modal>
  );
}
