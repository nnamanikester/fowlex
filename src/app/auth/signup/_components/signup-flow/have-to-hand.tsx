"use client";

import { House, Landmark, MapPin } from "lucide-react";

/** What to have to hand before starting. */
export function HaveToHand() {
  return (
    <div className="space-y-4">
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">Have these to hand</p>
      <ul className="divide-y divide-line border-y border-line">
        {[
          { icon: MapPin, text: "Your farm's name and where it is" },
          { icon: House, text: "How many houses (pens) it has, and the birds each holds" },
          { icon: Landmark, text: "Your bank account, if customers will pay you online" },
        ].map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-center gap-4 py-3.5 text-[16px] leading-6 text-fg">
            <Icon className="size-5 shrink-0 text-brand-fg" strokeWidth={1.75} aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}
