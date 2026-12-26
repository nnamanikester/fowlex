"use client";

import { useRouter } from "next/navigation";

import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { authRequest } from "@/lib/auth/client";
import type { MessageDetail } from "@/lib/messages/service";

/** Taking a message down, and deleting a draft: each confirmed first. */
export function EndingSheets({
  loaded,
  ending,
  setEnding,
  removing,
  setRemoving,
  setLoaded,
}: {
  loaded: MessageDetail;
  ending: boolean;
  setEnding: (ending: boolean) => void;
  removing: boolean;
  setRemoving: (removing: boolean) => void;
  setLoaded: (message: MessageDetail) => void;
}) {
  const router = useRouter();
  return (
    <>
      <ConfirmSheet
        open={ending}
        onClose={() => setEnding(false)}
        destructive
        title={`Take down "${loaded.title}"`}
        consequences={[
          "It stops showing in the app at once, for everyone it was for.",
          `What people did stays here: ${loaded.stats.seen} seen, ${loaded.stats.clicked} clicked.`,
          loaded.emailedAt ? "The email already went; it can't be called back." : "No email goes.",
        ]}
        confirmLabel="Take it down"
        onConfirm={async (reason) => {
          const r = await authRequest<{ message: MessageDetail }>(`/api/announcements/${loaded.id}/end`, "POST", {
            reason,
          });
          setLoaded(r.message);
          setEnding(false);
          done("Taken down");
        }}
      />
      <ConfirmSheet
        open={removing}
        onClose={() => setRemoving(false)}
        destructive
        reason={false}
        title="Delete this draft"
        consequences={["It's gone; it was never shown to anyone."]}
        confirmLabel="Delete it"
        onConfirm={async () => {
          await authRequest(`/api/announcements/${loaded.id}`, "DELETE");
          done("Draft deleted");
          router.push("/messages");
        }}
      />
    </>
  );
}
