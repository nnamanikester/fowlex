import Link from "next/link";

import { cn } from "@/lib/utils";
import { useFeature } from "@/lib/workspace";

export const VIEWS = ["analytics", "list"] as const;
export type View = (typeof VIEWS)[number];

/** The view from the address: the analysis first, unless the list was asked for. */
export const readView = (raw: unknown): View => (raw === "list" ? "list" : "analytics");

/**
 * A page's two views: its analysis first, then the full list ("Customers", "Invoices"). The choice
 * is in the address (`?view=list`), with the rest of the address kept, so it's shared and
 * remembered on refresh.
 */
export function ViewTabs({
  view,
  listLabel,
  path,
  query = {},
}: {
  view: View;
  listLabel: string;
  /** The page's path, e.g. "/customers". */
  path: string;
  /** The rest of the address to keep (period, filters). */
  query?: Record<string, string | string[] | undefined>;
}) {
  // Without analytics in the plan there's only the list: no tabs to choose between.
  const analytics = useFeature("analytics");
  const href = (v: View) => {
    const params = new URLSearchParams();
    for (const [k, value] of Object.entries(query)) if (k !== "view" && typeof value === "string") params.set(k, value);
    if (v === "list") params.set("view", "list");
    const s = params.toString();
    return s ? `${path}?${s}` : path;
  };
  if (!analytics) return null;
  return (
    <nav aria-label="Views" className="border-b border-line">
      <ul className="-mb-px flex gap-6">
        {(
          [
            ["analytics", "Analytics"],
            ["list", listLabel],
          ] as const
        ).map(([v, label]) => (
          <li key={v}>
            <Link
              href={href(v)}
              scroll={false}
              aria-current={view === v ? "page" : undefined}
              className={cn(
                "focus-ring inline-flex h-10 items-center rounded-t-md border-b-2 text-sm font-semibold transition-colors",
                view === v ? "border-brand text-fg" : "border-transparent text-fg-muted hover:text-fg",
              )}
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
