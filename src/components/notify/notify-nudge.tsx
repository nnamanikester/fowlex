"use client";

import * as React from "react";
import { BellRing } from "lucide-react";

import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";
import { canNotify, currentSubscription, turnOn } from "@/lib/notify/client";

export const ASKED_KEY = "fowlex_notify_asked";

const asked = () => {
  try {
    return window.localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return false;
  }
};
const markAsked = () => {
  try {
    window.localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // Asked again next time: harmless.
  }
};

/**
 * The calm moment to offer reminders: the day's log is saved. Once per phone, only where it can work
 * (the phone can show notifications, hasn't been asked or said no, Fowlex is set up to send).
 */
export function NotifyNudge() {
  const [key, setKey] = React.useState<string | null>(null);
  const [state, setState] = React.useState<"hidden" | "ask" | "on">("hidden");

  React.useEffect(() => {
    let live = true;
    void (async () => {
      if (!canNotify() || Notification.permission !== "default" || asked() || (await currentSubscription())) return;
      const choices = await authRequest<{ publicKey: string | null }>("/api/account/notifications", "GET").catch(
        () => null,
      );
      if (live && choices?.publicKey) {
        setKey(choices.publicKey);
        setState("ask");
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  if (state === "hidden") return null;
  if (state === "on")
    return (
      <p className="text-sm text-fg-muted" role="status">
        Done. This phone will remind you when the day isn&apos;t logged.
      </p>
    );
  return (
    <div className="rounded-xl border border-line bg-surface p-4 text-left">
      <div className="flex gap-3">
        <BellRing className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
        <div className="space-y-3">
          <p className="font-semibold text-fg-heading">A reminder on this phone when the day isn&apos;t logged?</p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={async () => {
                markAsked();
                const result = key ? await turnOn(key).catch(() => "unsupported" as const) : "unsupported";
                setState(result === "on" ? "on" : "hidden");
              }}
            >
              Yes, remind me
            </Button>
            <Button
              variant="ghost"
              changes={false}
              onClick={() => {
                markAsked();
                setState("hidden");
              }}
            >
              Not now
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
