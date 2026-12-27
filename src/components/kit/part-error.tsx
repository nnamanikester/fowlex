"use client";

import * as React from "react";
import { catchError, type ErrorInfo } from "next/error";
import { CloudOff, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { reportError } from "@/lib/observability/report";
import { cn } from "@/lib/utils";

type Props = { label?: string; className?: string };

/**
 * A part that didn't load: a small calm note in its own place, and a way to try again (the page's
 * data fetched afresh, then the part drawn again). Offline gets its own words. The rest of the page
 * never notices. Next's redirects and not-found pass through to the page, as they should.
 */
export function PartFailed({ error, retry, label, className }: Props & { error: unknown; retry: () => void }) {
  const [trying, setTrying] = React.useState(false);
  React.useEffect(() => {
    console.warn(error);
    void reportError(error);
  }, [error]);
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  return (
    <div
      role="alert"
      className={cn(
        "flex min-h-28 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-surface px-5 py-6 text-center",
        className,
      )}
    >
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <CloudOff className="size-4 shrink-0" aria-hidden />
        <span>
          {offline
            ? `You're offline. ${label ?? "This part"} loads once you're back online.`
            : `${label ?? "This part"} didn't load.`}
        </span>
      </p>
      <Button
        size="sm"
        variant="secondary"
        changes={false}
        loading={trying}
        onClick={() => {
          setTrying(true);
          retry();
          setTimeout(() => setTrying(false), 1500);
        }}
      >
        <RotateCw /> Try again
      </Button>
    </div>
  );
}

/** The part's error boundary (see Part). */
export const PartError = catchError((props: Props, { error, retry }: ErrorInfo) => (
  <PartFailed error={error} retry={retry} label={props.label} className={props.className} />
));
