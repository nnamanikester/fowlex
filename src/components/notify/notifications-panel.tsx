"use client";

import * as React from "react";
import { BellRing } from "lucide-react";
import { toast } from "sonner";

import { useInstallFlow } from "@/components/install/install";
import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { canNotify, currentSubscription, turnOff, turnOn } from "@/lib/notify/client";
import { KEPT_ON_PHONE, changeOrKeep } from "@/lib/offline/change";

export type NotifyChoices = {
  log: boolean;
  weekly: boolean;
  quietFrom: string;
  quietTo: string;
  devices: number;
  publicKey: string | null;
};

/** Every half hour, for quiet hours. */
const TIMES = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

type Here = "checking" | "unsupported" | "install-first" | "denied" | "off" | "on";

/**
 * Phone notifications (My account): turn them on for this phone, send a test, choose the daily log
 * reminders and quiet hours. Reminders come only as notifications, never by email.
 */
export function NotificationsPanel({ choices: initial }: { choices: NotifyChoices }) {
  const [choices, setChoices] = React.useState(initial);
  const [here, setHere] = React.useState<Here>("checking");
  const [busy, setBusy] = React.useState(false);
  const install = useInstallFlow();

  React.useEffect(() => {
    let live = true;
    void (async () => {
      let next: Here;
      // An iPhone or iPad gets notifications only once Fowlex runs from its Home Screen.
      if (install.available && /iPhone|iPad|iPod/i.test(navigator.userAgent) && !("PushManager" in window))
        next = "install-first";
      else if (!canNotify()) next = "unsupported";
      else if (Notification.permission === "denied") next = "denied";
      else next = (await currentSubscription()) ? "on" : "off";
      if (live) setHere(next);
    })();
    return () => {
      live = false;
    };
  }, [install.available, install.guide.kind]);

  const save = async (change: Partial<NotifyChoices>) => {
    const before = choices;
    setChoices({ ...choices, ...change });
    try {
      // With no signal the choice is kept on the phone (and shown as made) until it sends.
      const sent = await changeOrKeep<NotifyChoices>("/api/account/notifications", change, {
        label: "Your notification choices",
        farm: null,
      });
      if (sent.queued) toast.success(KEPT_ON_PHONE);
      else setChoices(sent.result);
    } catch (e) {
      setChoices(before);
      toast.error((e as AuthError).message);
    }
  };

  const on = async () => {
    if (!choices.publicKey) return;
    setBusy(true);
    try {
      const result = await turnOn(choices.publicKey);
      setHere(result === "on" ? "on" : result === "denied" ? "denied" : "unsupported");
      if (result === "on") {
        setChoices((c) => ({ ...c, devices: c.devices + 1 }));
        toast.success("Notifications are on for this phone.");
      }
    } catch (e) {
      // The browser's own failures ("Registration failed") mean nothing to a farmer: say what to do.
      const fromFowlex = typeof (e as AuthError)?.status === "number";
      toast.error(
        fromFowlex
          ? (e as AuthError).message
          : "This phone couldn't be set up for notifications. Check they're allowed for Fowlex in its settings, then try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const off = async () => {
    setBusy(true);
    try {
      await turnOff();
      setHere("off");
      setChoices((c) => ({ ...c, devices: Math.max(0, c.devices - 1) }));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      await authRequest("/api/account/notifications/test", "POST");
      toast.success("Sent. It should arrive in a moment.");
    } catch (e) {
      toast.error((e as AuthError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Phone notifications"
      title="Notifications"
      description="A tap on the shoulder when the day isn't logged, only on your phone, and the farm's week by email on Mondays."
    >
      <div className="space-y-5">
        <ThisPhone
          here={here}
          configured={!!choices.publicKey}
          busy={busy}
          onOn={on}
          onOff={off}
          onTest={test}
          install={install}
        />
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-semibold text-fg-heading">Daily log reminders</p>
            <p className="text-sm text-fg-muted">
              When a house isn&apos;t logged by the farm&apos;s logging time, and later if it&apos;s still not done.
            </p>
          </div>
          <ToggleSwitch checked={choices.log} onChange={(log) => void save({ log })} ariaLabel="Daily log reminders" />
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-semibold text-fg-heading">The week by email</p>
            <p className="text-sm text-fg-muted">
              On Mondays: days logged per house, birds, deaths, feed, sales and money, and what&apos;s coming.
            </p>
          </div>
          <ToggleSwitch
            checked={choices.weekly}
            onChange={(weekly) => void save({ weekly })}
            ariaLabel="The week by email"
          />
        </div>
        <div>
          <p className="font-semibold text-fg-heading">Quiet hours</p>
          <p className="text-sm text-fg-muted">Nothing arrives between these times.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Select
              aria-label="Quiet from"
              value={choices.quietFrom}
              onChange={(e) => void save({ quietFrom: e.target.value })}
            >
              {TIMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <span className="text-fg-muted">to</span>
            <Select
              aria-label="Quiet until"
              value={choices.quietTo}
              onChange={(e) => void save({ quietTo: e.target.value })}
            >
              {TIMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <p className="text-sm text-fg-muted">
          {choices.devices === 0
            ? "No phone gets your notifications yet."
            : choices.devices === 1
              ? "1 phone or browser gets your notifications."
              : `${choices.devices} phones or browsers get your notifications.`}
        </p>
      </div>
    </Panel>
  );
}

function ThisPhone({
  here,
  configured,
  busy,
  onOn,
  onOff,
  onTest,
  install,
}: {
  here: Here;
  configured: boolean;
  busy: boolean;
  onOn: () => void;
  onOff: () => void;
  onTest: () => void;
  install: ReturnType<typeof useInstallFlow>;
}) {
  const box = (children: React.ReactNode) => (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-subtle px-4 py-3">
      <BellRing className="size-5 shrink-0 text-brand" aria-hidden />
      {children}
    </div>
  );
  if (!configured) return box(<p className="text-sm text-fg-muted">Notifications aren&apos;t set up on Fowlex yet.</p>);
  if (here === "checking") return box(<p className="text-sm text-fg-muted">Checking this phone…</p>);
  if (here === "install-first")
    return box(
      <>
        <p className="min-w-0 flex-1 text-sm">
          On an iPhone, notifications work once Fowlex is on your Home Screen. Add it, open it from there, and turn them
          on.
        </p>
        <Button variant="secondary" changes={false} onClick={() => void install.start()}>
          Add to Home Screen
        </Button>
        {install.sheet}
      </>,
    );
  if (here === "unsupported")
    return box(
      <p className="text-sm text-fg-muted">
        This browser can&apos;t show notifications. Try Fowlex on your phone, from its home screen.
      </p>,
    );
  if (here === "denied")
    return box(
      <p className="text-sm">
        Notifications are blocked for Fowlex on this phone. Allow them in the phone&apos;s settings for this site, then
        come back here.
      </p>,
    );
  if (here === "off")
    return box(
      <>
        <p className="min-w-0 flex-1 text-sm">This phone doesn&apos;t get them yet.</p>
        <Button onClick={onOn} loading={busy}>
          Turn on for this phone
        </Button>
      </>,
    );
  return box(
    <>
      <p className="min-w-0 flex-1 text-sm font-semibold">On for this phone.</p>
      <Button variant="secondary" onClick={onTest} loading={busy}>
        Send a test
      </Button>
      <Button variant="ghost" onClick={onOff} disabled={busy}>
        Turn off here
      </Button>
    </>,
  );
}
