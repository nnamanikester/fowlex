"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

/** Something set already (going back): shown, not asked again. */
export function Saved({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-success-subtle/60 p-5">
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-success-fg" aria-hidden />
      <p className="text-[15px] leading-6">
        <span className="block font-semibold text-fg">{title}</span>
        <span className="text-fg-muted [overflow-wrap:anywhere]">{text}</span>
      </p>
    </div>
  );
}
