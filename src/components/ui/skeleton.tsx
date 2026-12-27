import * as React from "react";

import { cn } from "@/lib/utils";

/** A placeholder while something loads; `inline` draws it as a span, to sit inside text. */
export function Skeleton({
  className,
  inline = false,
  ...props
}: React.HTMLAttributes<HTMLElement> & { inline?: boolean }) {
  const Tag = inline ? "span" : "div";
  return (
    <Tag
      className={cn("animate-pulse rounded-lg bg-surface-muted", inline && "block", className)}
      aria-hidden
      {...props}
    />
  );
}
