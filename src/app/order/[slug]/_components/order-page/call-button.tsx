"use client";

import { Phone } from "lucide-react";

import { cn } from "@/lib/utils";

export function CallButton({ phone, name, className }: { phone: string; name: string; className?: string }) {
  return (
    <a
      href={`tel:${phone.replace(/\s/g, "")}`}
      className={cn(
        "focus-ring inline-flex min-h-12 items-center gap-2 rounded-xl border border-line-strong bg-surface px-5 font-semibold text-fg",
        className,
      )}
    >
      <Phone className="size-4" aria-hidden /> Call {name}
    </a>
  );
}
