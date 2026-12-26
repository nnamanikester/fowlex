"use client";

import { cn } from "@/lib/utils";

export function Figure({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className={cn("num text-lg font-semibold", warn ? "text-danger-fg" : "text-fg-heading")}>{value}</dd>
    </div>
  );
}
