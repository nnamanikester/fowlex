"use client";

import Image from "next/image";
import { Clock } from "lucide-react";

/** The welcome's mark, and how long sign-up takes. */
export function WelcomeMark() {
  return (
    <span className="mb-2 block space-y-5">
      <span aria-hidden className="relative mx-0 grid size-28 place-items-center">
        <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgb(var(--comb)/0.16),transparent_70%)]" />
        <Image
          src="/brand/fowlex-mark-color.svg"
          alt=""
          width={96}
          height={99}
          priority
          className="relative dark:hidden"
        />
        <Image
          src="/brand/fowlex-mark-reverse.svg"
          alt=""
          width={96}
          height={99}
          priority
          className="relative hidden dark:block"
        />
      </span>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-semibold text-fg-muted">
        <Clock className="size-3.5" aria-hidden />
        About 5 minutes
      </span>
    </span>
  );
}
