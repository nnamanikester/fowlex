"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Initials on a soft brand tile: people round with two letters, customers (businesses) squared with
 * one. With `src` (a person's photo), the photo instead; the initials if it doesn't load.
 */
export function Avatar({
  name,
  shape = "circle",
  size = 32,
  className,
  src,
}: {
  name: string;
  shape?: "circle" | "square";
  size?: number;
  className?: string;
  src?: string | null;
}) {
  const [broken, setBroken] = React.useState<string | null>(null);
  if (src && broken !== src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        aria-hidden
        width={size}
        height={size}
        onError={() => setBroken(src)}
        style={{ width: size, height: size }}
        className={cn("shrink-0 object-cover", shape === "circle" ? "rounded-full" : "rounded-lg", className)}
      />
    );
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, shape === "square" ? 1 : 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      className={cn(
        "inline-grid shrink-0 select-none place-items-center bg-brand-subtle font-bold text-brand-fg",
        shape === "circle" ? "rounded-full" : "rounded-lg",
        className,
      )}
    >
      {initials}
    </span>
  );
}
