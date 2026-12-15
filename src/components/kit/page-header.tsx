import * as React from "react";

import { HelpLink } from "@/components/help/help-link";
import type { HelpScreen } from "@/lib/help/catalog";
import { cn } from "@/lib/utils";

/**
 * The top of every page: one title, one sentence on what the page is for, the page's actions, and
 * (with `help`, the page's screen) a quiet "How this works" opening its guide, when there is one.
 */
export function PageHeader({
  title,
  description,
  actions,
  help,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  help?: HelpScreen | React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-4 pb-6", className)}>
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-fg-heading">{title}</h1>
        {description && <p className="max-w-2xl text-base text-fg-muted">{description}</p>}
        {help && (typeof help === "string" ? <HelpLink screen={help as HelpScreen} className="pt-1" /> : help)}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
