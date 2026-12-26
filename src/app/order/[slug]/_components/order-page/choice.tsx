"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export function Choice({
  checked,
  onClick,
  icon,
  title,
  detail,
}: {
  checked: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={cn(
        "focus-ring flex items-center gap-3 rounded-xl border p-4 text-left transition-colors [&_svg]:size-5",
        checked ? "border-charcoal bg-charcoal text-white" : "border-line bg-surface text-fg hover:border-line-strong",
      )}
    >
      {icon}
      <span className="min-w-0 space-y-0.5">
        <span className="block font-semibold">{title}</span>
        <span className={cn("block text-xs", checked ? "text-white/70" : "text-fg-muted")}>{detail}</span>
      </span>
    </button>
  );
}
