"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export function Choice({
  checked,
  disabled,
  onSelect,
  icon,
  title,
  detail,
}: {
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onSelect()}
      className={cn(
        "focus-ring flex items-start gap-3 rounded-xl border p-3 text-left",
        checked ? "border-brand bg-brand-subtle" : "border-line bg-surface",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span className={cn("mt-0.5 [&_svg]:size-5", checked ? "text-brand-fg" : "text-fg-subtle")}>{icon}</span>
      <span>
        <span className="block font-semibold text-fg">{title}</span>
        <span className="block text-sm text-fg-muted">{detail}</span>
      </span>
    </button>
  );
}
