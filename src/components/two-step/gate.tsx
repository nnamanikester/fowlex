"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";

import { TwoStepSetup } from "./setup";
import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";

const dayFormat = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "long", timeZone: "Africa/Lagos" });

/**
 * The calm ask, in place of the page, for an owner or finance person without two-step sign-in:
 * why (they can move the business's money), and setting it up right here. While their week of
 * "Not now" lasts it can wait a day; after, it's the one thing to do.
 */
export function TwoStepGate({ state, until }: { state: "grace" | "due"; until: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <section
      aria-labelledby="two-step-gate"
      className="mx-auto w-full max-w-xl rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-8"
    >
      <span className="grid size-12 place-items-center rounded-xl bg-brand-subtle text-brand-fg" aria-hidden>
        <ShieldCheck className="size-6" />
      </span>
      <h1 id="two-step-gate" className="mt-4 text-2xl font-bold text-fg-heading">
        Keep your business&apos;s money safe
      </h1>
      <p className="mt-2 text-[15px] leading-6 text-fg-muted">
        You can move money in Fowlex, so signing in takes a second step: a passkey on this device, or a code from an
        app. Even if someone learns your password, they can&apos;t get in without it.
      </p>
      {state === "grace" && until && (
        <p className="mt-2 text-sm text-fg-muted">You can do this later, until {dayFormat.format(new Date(until))}.</p>
      )}
      <div className="mt-6 border-t border-line pt-6">
        <TwoStepSetup onDone={() => router.refresh()} />
      </div>
      {state === "grace" && (
        <div className="mt-6 border-t border-line pt-4">
          <Button
            variant="ghost"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await authRequest("/api/account/two-step/later", "POST");
              } finally {
                setBusy(false);
                router.refresh();
              }
            }}
          >
            Not now
          </Button>
        </div>
      )}
    </section>
  );
}
