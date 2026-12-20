"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Laptop, LogOut } from "lucide-react";
import { toast } from "sonner";

import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DeviceView } from "@/lib/auth/devices";

const when = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
});
const at = (iso: string) => when.format(new Date(iso));
const METHOD = { password: "Password", "two-step": "Password and second step", passkey: "Passkey" } as const;

/**
 * Where someone is signed in (the app's or the console's devices, under `base`): each device, this
 * one marked, signing one out, or every other one.
 */
export function DevicesPanel({
  devices,
  base,
  description,
}: {
  devices: DeviceView[];
  /** `/api/account/devices` in the app, `/api/me/devices` in the console. */
  base: string;
  description: string;
}) {
  const router = useRouter();
  const [problem, setProblem] = React.useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setProblem(null);
    try {
      await fn();
      toast.success(done);
      router.refresh();
    } catch (error) {
      setProblem((error as AuthError).message);
    }
  };
  return (
    <Panel
      label="Signed-in devices"
      title="Where you're signed in"
      description={description}
      footer={
        devices.length > 1 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => act(() => authRequest(base, "DELETE"), "Signed out everywhere else.")}
          >
            <LogOut className="size-4" aria-hidden />
            Sign out everywhere else
          </Button>
        )
      }
      flush
    >
      {problem && (
        <div className="px-5 pt-4">
          <FormAlert title={problem} />
        </div>
      )}
      <ul className="divide-y divide-line">
        {devices.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <span className="flex min-w-0 items-center gap-3">
              <Laptop className="size-5 shrink-0 text-fg-subtle" aria-hidden />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold text-fg">
                  {d.name}
                  {d.current && <Badge tone="info">This device</Badge>}
                </span>
                <span className="block text-xs text-fg-subtle">
                  Signed in {at(d.signedInAt)} · {METHOD[d.method]} · Last used {at(d.lastSeenAt)}
                </span>
              </span>
            </span>
            {!d.current && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => act(() => authRequest(`${base}/${d.id}`, "DELETE"), `${d.name} signed out.`)}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
