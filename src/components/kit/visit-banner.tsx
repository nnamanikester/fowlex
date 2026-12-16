"use client";

import * as React from "react";
import { ShieldCheck } from "lucide-react";

import { authRequest } from "@/lib/auth/client";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

/**
 * Across the top of the app for the whole of a support visit (src/lib/admin/impersonate.ts), in
 * the console's violet: who from Fowlex is looking, whether they can change anything, when it
 * ends, and the button that ends it now.
 */
export function VisitBanner({ byName, readOnly, endsAt }: { byName: string; readOnly: boolean; endsAt: string }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <div
      role="status"
      className="flex h-8 items-center justify-center gap-2 overflow-hidden whitespace-nowrap bg-admin px-3 text-center text-xs font-semibold text-admin-ink sm:gap-3 sm:text-sm"
    >
      <ShieldCheck className="size-4 shrink-0" aria-hidden />
      {/* One line everywhere: the app's header sits right under it. */}
      <span className="min-w-0 truncate">
        <span className="sm:hidden">
          {byName} (Fowlex), {readOnly ? "read-only" : "can change things"}, until {time(endsAt)}
        </span>
        <span className="hidden sm:inline">
          {byName} from Fowlex is looking at this business to help, {readOnly ? "read-only" : "able to change things"},
          until {time(endsAt)}.
        </span>
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await authRequest("/api/auth/visit/end", "POST").catch(() => undefined);
          window.location.assign(new URL("/auth/login?reason=visit_ended", window.location.href).href);
        }}
        className="focus-ring shrink-0 rounded-md bg-white/15 px-2 py-0.5 text-xs font-bold hover:bg-white/25 disabled:opacity-60"
      >
        {busy ? "Ending…" : "End visit"}
      </button>
    </div>
  );
}
