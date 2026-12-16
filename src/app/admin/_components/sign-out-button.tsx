"use client";

import * as React from "react";
import { LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";

/** Signs out of the console in this browser, then back to sign in. */
export async function signOutOfConsole() {
  // Signed out either way: an ended session has nothing left to clear.
  await authRequest("/api/session", "DELETE").catch(() => undefined);
  // A full load, so nothing the console showed stays in the browser's memory.
  window.location.assign(new URL("/sign-in", window.location.href).href);
}

/** Signs out of the console, as a button. */
export function SignOutButton({ className }: { className?: string }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <Button
      variant="secondary"
      className={className}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        await signOutOfConsole();
      }}
    >
      <LogOut className="size-4" aria-hidden />
      Sign out
    </Button>
  );
}
