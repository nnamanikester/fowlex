"use client";

import type * as React from "react";

import { Button, buttonClasses } from "@/components/ui/button";
import type { Size, Variant } from "@/components/ui/button-classes";
import { useOnline } from "@/lib/offline/online";

/** Why a download waits for a signal. */
export const DOWNLOAD_NEEDS_SIGNAL = "Needs a signal. Fowlex makes the file, so it downloads with a signal.";

/**
 * A file Fowlex makes (a report's PDF or CSV, a statement): a plain download link with a signal;
 * with none, calmly disabled, saying it needs a signal and why (docs/offline.md).
 */
export function DownloadLink({
  href,
  variant = "secondary",
  size = "sm",
  label,
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  /** What it downloads, read out ("Download PDF"). */
  label?: string;
  children: React.ReactNode;
}) {
  const online = useOnline();
  if (!online)
    return (
      <Button variant={variant} size={size} disabled reason={DOWNLOAD_NEEDS_SIGNAL} aria-label={label} changes={false}>
        {children}
      </Button>
    );
  return (
    <a href={href} download aria-label={label} className={buttonClasses({ variant, size })}>
      {children}
    </a>
  );
}
