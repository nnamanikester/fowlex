"use client";

import * as React from "react";
import { CloudOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { forgetOfflinePages } from "@/components/offline-ready";
import { authRequest } from "@/lib/auth/client";
import { flushOutbox, waitingToSend } from "@/lib/offline/outbox";
import { useOnline } from "@/lib/offline/online";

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

/** "3 things haven't sent yet. Send them now, or keep them for when you sign in again." */
export function signOutWords(waiting: number) {
  return `${waiting === 1 ? "1 thing hasn't" : `${waiting} things haven't`} sent yet. Send ${
    waiting === 1 ? "it" : "them"
  } now, or keep ${waiting === 1 ? "it" : "them"} for when you sign in again.`;
}

/**
 * In the shell, with saves of theirs not sent: send them now, or keep them on this phone for when
 * they sign in again (nobody else's session ever sends them, or sees them). Signing out works in a
 * business that only reads too, so no button counts as a change.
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
  const online = useOnline();
  const signOutNow = useSignOutNow();
  const [busy, setBusy] = React.useState<"send" | "keep" | null>(null);
  const close = () => !busy && setAsking(0);
  const leave = async (how: "send" | "keep") => {
    setBusy(how);
    try {
      if (how === "send") {
        await flushOutbox();
        const left = waitingToSend();
        // Some couldn't go (no signal after all, or refused): asked again with what's left.
        if (left) return setAsking(left);
      }
      await signOutNow();
      setAsking(0);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open={waiting > 0} onClose={close} title="Sign out?" compact>
      <div className="space-y-5">
        <div className="flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-full bg-warning-subtle text-warning-fg" aria-hidden>
            <CloudOff className="size-5" />
          </span>
          <h2 className="mt-3 text-balance text-lg font-extrabold tracking-tight text-fg-heading">Sign out?</h2>
          <p className="mt-1.5 max-w-[34ch] text-sm leading-6 text-fg-muted">{signOutWords(waiting)}</p>
        </div>
        <div className="grid gap-2">
          <Button
            changes={false}
            loading={busy === "send"}
            disabled={!online || !!busy}
            reason={online ? undefined : "No signal right now"}
            onClick={() => void leave("send")}
          >
            Send now, then sign out
          </Button>
          <Button
            variant="secondary"
            changes={false}
            loading={busy === "keep"}
            disabled={!!busy}
            onClick={() => void leave("keep")}
          >
            Keep them and sign out
          </Button>
          <Button variant="ghost" changes={false} disabled={!!busy} onClick={close}>
            Stay signed in
          </Button>
        </div>
      </div>
    </Modal>
  );
}
